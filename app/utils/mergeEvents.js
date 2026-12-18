import { getEventDiscipline } from './eventClassifier.js';
import { isSameEvent, hasIncompatibleDisciplines, normalizeText } from '../lib/merging/eventMatcher.js';
import { getPreferredEventLink } from '../lib/publicEvent.js';
import {categoryStatus} from './categoryEvidence.js';
import { eventDateDisplay } from './eventDateDisplay.js';

// Keep aliases in the presentation layer so old links, saved IDs and source
// filters survive a rename. Do not apply fuzzy matching to two official rows.
const literal = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .toLowerCase().replace(/’/g,"'").replace(/\s+/g,' ').trim();
const venue = event => literal(event.distrito || event.details).replace(/,\s*portugal$/, '');
const editionSlug = (event, year) => {
    let slug = event.link?.match(/^https:\/\/(?:www\.)?stopandgo\.net\/events\/([\w-]+)\/?(?:[?#].*)?$/i)?.[1];
    while (slug?.endsWith('-' + year)) slug = slug.slice(0, -5);
    return slug;
};
function samePublishedEdition(a,b,day) {
    if (!a.source || !b.source || /Quarentena/.test(a.source + b.source)) return false;
    const year = day.slice(0,4);
    const title = event => {
        const name = literal(event.title);
        return name.endsWith(' ' + year) ? name.slice(0,-5) : name;
    };
    const first = title(a), second = title(b);
    const pair = [first,second].sort().join('|');
    const location = venue(a);
    const samePlace = location && !['a definir','portugal','todos'].includes(location) && location === venue(b);
    const official = a.source.includes('FPC') && b.source.includes('FPC');
    const bothFpc = a.id?.startsWith('fpc-') && b.id?.startsWith('fpc-');
    let match = false;
    if (bothFpc && official) {
        // These two published 2027 FPC pairs differ only in the competition label.
        match = (day === '2027-11-07' && samePlace && location === 'ourique' && pair === 'alentejo gravel|uci alentejo gravel') ||
            (day === '2027-07-31' && location === venue(b) && pair === 'campeonato nacional de paraciclismo|campeonatos nacionais paraciclismo');
        if (match && (a.escaloes?.length || b.escaloes?.length)) return false;
    } else if (official && day === '2027-02-27' && pair === 'granfondo leiria region - terras de sico|uci granfondo leiria region') {
        match = [location, venue(b)].sort().join('|') === 'leiria|pombal';
    } else if (!bothFpc && samePlace && first.length > 5 && a.ambito === b.ambito) {
        const one = editionSlug(a,year), two = editionSlug(b,year);
        const samePage = one && one === two;
        const federationAndOrganizer = official && (a.source === 'FPC') !== (b.source === 'FPC');
        match = (samePage && first === second) || (federationAndOrganizer &&
            (first === second || (day === '2027-03-14' && pair === 'viana granfondo|viana granfondo by ktm')));
    }
    if (!match || hasIncompatibleDisciplines(a,b)) return false;
    const left = eventDateDisplay(a), right = eventDateDisplay(b);
    return left.start === day && right.start === day && left.end === right.end;
}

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
    const identity = event => {
        let title = normalizeText((event.title || '').replace(/^ngps\s*[-–:]?\s*/i, '').replace(/\bgf\b/gi, 'granfondo'));
        if (title.endsWith(' ' + location)) title = title.slice(0, -(location.length + 1));
        return title;
    };
    return identity(a).length > 5 && identity(a) === identity(b);
}

export function mergeEvents(events) {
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
        if (!key) return;
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(i);
    }
    events.forEach((event,i) => {
        index(days, calendarDays[i], i);
        index(labels, event.date, i);
    });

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
            const checked=duplicates.filter(event=>event.lastVerifiedAt).sort((a,b)=>Date.parse(b.lastVerifiedAt)-Date.parse(a.lastVerifiedAt))[0];
            if(checked){bestEvent.lastVerifiedAt=checked.lastVerifiedAt;bestEvent.lastVerifiedSource=checked.lastVerifiedSource;}
        } else {
            bestEvent = { ...bestEvent, _allIds: [...new Set([bestEvent.id, ...(bestEvent._allIds || [])])] };
        }

        bestEvent.tag = getEventDiscipline(bestEvent);
        merged.push(bestEvent);
    }
    return merged;
}
