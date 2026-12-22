import { getEventDiscipline } from './eventClassifier.js';
import { isSameEvent, hasIncompatibleDisciplines, normalizeText } from '../lib/merging/eventMatcher.js';
import { getPreferredEventLink, isFpcUrl } from '../lib/publicEvent.js';
import {categoryStatus} from './categoryEvidence.js';
import { officialRaceDay, samePublishedEdition } from '../lib/merging/editionIdentity.js';
import { eventDateDisplay } from './eventDateDisplay.js';
import { withRaceDay } from '../lib/merging/raceWeekend.js';

// Already aggregated sources may contain FPC without being an original FPC row.
// Allow only exact open-ride identities at the same location in that case.
function sameOpenRide(a, b) {
    if (a.ambito !== 'Prova Aberta' || b.ambito !== 'Prova Aberta') return false;
    if (a.id?.startsWith('fpc-') && b.id?.startsWith('fpc-')) return false;
    if ([a, b].some(e => e.source?.includes('Quarentena'))) return false;
    const town = event => normalizeText((event.details || '').split('|')[0]);
    const location = town(a);
    if (!location || location === 'portugal' || location !== town(b)) return false;
    if(hasIncompatibleDisciplines(a,b))return false;
    if (eventDateDisplay(a).end !== eventDateDisplay(b).end) return false;
    const numbers = e => (e.title || '').replace(/\b20\d\d\b/g,'').match(/\d+/g)?.join(',') || '';
    if (numbers(a) !== numbers(b)) return false;
    const identity = event => {
        let title = normalizeText((event.title || '').replace(/^ngps\s*[-–:]?\s*/i, '').replace(/\bgf\b/gi, 'granfondo'));
        if (title.endsWith(' ' + location)) title = title.slice(0, -(location.length + 1));
        return title;
    };
    return identity(a).length > 5 && identity(a) === identity(b);
}

export function mergeEvents(records) {
    const events = records.map(withRaceDay);
    const merged = [];
    
    const getInfoScore = (e) => {
        let score = 0;
        if (e.details && e.details !== 'A definir') score += 2;
        if (e.escaloes && e.escaloes.length > 0) score += 2;
        if (e.extraLinks && e.extraLinks.length > 0) score += 3;
        if (e.distrito && e.distrito !== 'Todos') score += 1;
        if (e.regiao && e.regiao !== 'Todas') score += 1;
        if (e.ambito && e.ambito !== 'Todos') score += 1;
        if (e.tag) score += 1;
        // Break information ties with the actual registration page. Polling a
        // generic federation calendar later must not rename the event.
        if (e.link && !isFpcUrl(e.link)) score += 0.5;
        return score;
    };

    const processed = new Set();
    const calendarDays = events.map(event => {
        const date = new Date(event.sortDate);
        return event.sortDate && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : null;
    });

    // Preserve the original candidate order and both matching rules without
    // scanning every unrelated day for every event.
    const days = new Map(), labels = new Map();
    function index(map, key, i) {
        if (key == null || key === '') return;
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(i);
    }
    events.forEach((event,i) => {
        index(days, calendarDays[i], i);
        index(labels, event.date, i);
    });
    // Resolve only exact, unambiguous Saturday–Sunday listings. Keep the
    // original rows for source links, favorites and the individual pages.
    const weekends = new Map();
    events.forEach((row,i) => {
        if (!calendarDays[i] || new Date(calendarDays[i]).getUTCDay() !== 6) return;
        const end = eventDateDisplay(row).end;
        if (!end || end === calendarDays[i]) return;
        const matches = (days.get(end) || []).filter(j => officialRaceDay(row,events[j]) === events[j]);
        if (matches.length === 1) index(weekends, matches[0], i);
    });
    for (const [j, listings] of weekends) {
        if (listings.length !== 1) continue;
        const i = listings[0];
        events[i] = {...events[i], date:events[j].date, sortDate:events[j].sortDate};
        calendarDays[i] = calendarDays[j];
        index(days,calendarDays[i],i);
    }

    for (let i = 0; i < events.length; i++) {
        if (processed.has(i)) continue;
        const current = events[i];
        let bestEvent = current;
        let bestScore = getInfoScore(current);
        const duplicates = [current];

        const candidates = new Set([...(days.get(calendarDays[i]) || []), ...(labels.get(current.date) || [])]);
        for (const j of [...candidates].sort((a,b) => a-b)) {
            if (j <= i || processed.has(j)) continue;
            const candidate = events[j];
            const sameDay = calendarDays[i] && calendarDays[i] === calendarDays[j];
            if ((sameDay || (current.date && current.date === candidate.date)) && (isSameEvent(current, candidate) ||
                (sameDay && (samePublishedEdition(current, candidate, calendarDays[i]) || sameOpenRide(current, candidate))))) {
                duplicates.push(candidate);
                processed.add(j);
                const score = getInfoScore(candidate);
                if (score > bestScore || (score === bestScore && Date.parse(candidate.lastVerifiedAt) > Date.parse(bestEvent.lastVerifiedAt))) {
                    bestScore = score;
                    bestEvent = candidate;
                }
            }
        }
        
        if (duplicates.length > 1) {
            bestEvent = { ...bestEvent };
            bestEvent._allIds = [...new Set(duplicates.flatMap(d => [d.id, ...(d._allIds || [])]))];
            const allExtraLinks = [];
            const allEscaloes = new Set();
            
            duplicates.forEach(d => {
                if (d.link) allExtraLinks.push({ label: d.source || d.title, link: d.link });
                if (d.extraLinks) allExtraLinks.push(...d.extraLinks);
                if (d.escaloes) d.escaloes.forEach(e => allEscaloes.add(e));
                if (!bestEvent.distrito && d.distrito) bestEvent.distrito = d.distrito;
                if (!bestEvent.regiao && d.regiao) bestEvent.regiao = d.regiao;
                if (!bestEvent.ambito && d.ambito) bestEvent.ambito = d.ambito;
                for (const field of ['registrationOpensAt', 'registrationClosesAt', 'prices']) {
                    if (!bestEvent[field] && d[field]) bestEvent[field] = d[field];
                }
            });
            
            const uniqueLinksMap = new Map();
            if (bestEvent.extraLinks) bestEvent.extraLinks.forEach(l => uniqueLinksMap.set(l.link, l));
            allExtraLinks.forEach(l => uniqueLinksMap.set(l.link, l));
            bestEvent.extraLinks = Array.from(uniqueLinksMap.values());
            const preferred = getPreferredEventLink(bestEvent.link, bestEvent.extraLinks);
            if (preferred) {
                bestEvent.link = preferred;
            }
            
            if (allEscaloes.size > 0) bestEvent.escaloes = Array.from(allEscaloes);
            bestEvent._mergedSources = [...new Set(duplicates.flatMap(d => d._mergedSources || [d.source]).filter(Boolean))];
            bestEvent._mergedScopes = [...new Set(duplicates.flatMap(d => d._mergedScopes || [d.ambito]).filter(Boolean))];
            bestEvent._mergedTitles = [...new Set(duplicates.flatMap(d => d._mergedTitles || [d.title]).filter(Boolean))];
            bestEvent._mergedLocations = [...new Set(duplicates.flatMap(d => d._mergedLocations || [d.distrito]).filter(Boolean))];
            const confirmed=duplicates.filter(event=>categoryStatus(event).status==='published').sort((a,b)=>Date.parse(b.categoryEvidence.checkedAt)-Date.parse(a.categoryEvidence.checkedAt))[0];
            if(confirmed)bestEvent.categoryEvidence=confirmed.categoryEvidence;
            const facts=duplicates.map(d=>d.raceFacts).filter(f=>f && f.day===eventDateDisplay(bestEvent).start)
                .sort((a,b)=>Number(b.origin==='organizer')-Number(a.origin==='organizer')||Date.parse(b.checkedAt)-Date.parse(a.checkedAt));
            if(facts.length)bestEvent.raceFacts=facts[0];
            const checked=duplicates.filter(event=>event.lastVerifiedAt).sort((a,b)=>Date.parse(b.lastVerifiedAt)-Date.parse(a.lastVerifiedAt))[0];
            if(checked){bestEvent.lastVerifiedAt=checked.lastVerifiedAt;bestEvent.lastVerifiedSource=checked.lastVerifiedSource;}
        } else {
            bestEvent = { ...bestEvent, _allIds: [...new Set([bestEvent.id, ...(bestEvent._allIds || [])])] };
        }

        bestEvent.tag = getEventDiscipline(bestEvent) || duplicates.find(e => e.tag)?.tag || '';
        merged.push(bestEvent);
    }
    return merged;
}
