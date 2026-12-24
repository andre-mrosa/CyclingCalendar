import { eventDateDisplay } from '../../utils/eventDateDisplay.js';
import { hasIncompatibleDisciplines } from './eventMatcher.js';
import { verifiedWeekend } from './raceWeekend.js';
import { matchingLocality } from '../publishedVenue.js';

const literal = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .toLowerCase().replace(/’/g,"'").replace(/\s+/g,' ').trim();
const venue = event => literal(event.details?.split('|')[0] || matchingLocality(event)).replace(/,\s*portugal$/, '');
const knownVenue = place => Boolean(place && !['a definir','portugal','todos','a anunciar','tbd'].includes(place));
const hasFpc = row => row.source?.split(',').some(value => value.trim() === 'FPC');
const simpleTitle = (event,year) => literal(event.title).replace(new RegExp(' ' + year + '$'),'')
    .replace(/\b(?:grandfondo|gran fondo|gf)\b/g,'granfondo');

// A date is embedded in an FPC ID. Only a complete, unambiguous season can
// establish that the previous listing disappeared rather than gained a sibling.
export function isOfficialRevision(old, fresh, season) {
    if (!season || fresh.source !== 'FPC' || !old.id?.startsWith('fpc-') || old.source !== 'FPC' ||
        !knownVenue(venue(fresh)) || venue(old) !== venue(fresh) ||
        !fresh.title || literal(old.title) !== literal(fresh.title) ||
        (old.ambito && fresh.ambito && old.ambito !== fresh.ambito) || hasIncompatibleDisciplines(old,fresh)) return false;
    const a = eventDateDisplay(old), b = eventDateDisplay(fresh);
    if (!a.start || !b.start || a.year !== b.year || a.singleDay !== b.singleDay ||
        Math.abs(Date.parse(a.start)-Date.parse(b.start)) > 31*86400000) return false;
    if (a.singleDay) {
        if (!old.tag || !fresh.tag || simpleTitle(fresh,b.year).length < 12 ||
            /\b(?:passeio|treino|escolas|avaliacoes)\b/.test(literal(fresh.title))) return false;
    } else if (a.start !== b.start && a.end !== b.end) return false;
    if (season.some(row => row.id === old.id)) return false;
    const matches = season.filter(row => literal(row.title) === literal(fresh.title) && venue(row) === venue(fresh));
    return matches.length === 1 && matches[0].id === fresh.id;
}

// A federation race day can narrow an organizer's weekend. This only applies
// to an open Granfondo, never to two stand-alone days or a stage race.
export function officialRaceDay(a,b) {
    if (!a.source || !b.source || /Quarentena/.test(a.source+b.source) || !knownVenue(venue(a)) ||
        venue(a) !== venue(b) || (a.source === 'FPC' && b.source === 'FPC')) return null;
    const official = hasFpc(a) && eventDateDisplay(a).singleDay ? a :
        hasFpc(b) && eventDateDisplay(b).singleDay ? b : null;
    if (!official) return null;
    const listing = official === a ? b : a;
    if (listing.source === 'FPC' || ![a,b].every(e => (!e.ambito || e.ambito === 'Prova Aberta') &&
        (!e.tag || ['Granfondo','Estrada'].includes(e.tag)))) return null;
    const race = eventDateDisplay(official), range = eventDateDisplay(listing);
    if (!range.start || range.singleDay || race.end !== range.end || range.year !== race.year ||
        new Date(range.start).getUTCDay() !== 6 || Date.parse(range.end)-Date.parse(range.start) !== 86400000) return null;
    const title = simpleTitle(official,race.year);
    if (title !== simpleTitle(listing,race.year) || !/\bgranfondo\b/.test(title) ||
        title === 'granfondo' || /\b(etapas?|stages?|kids|juniores|taca|contra.relogio|cri|dois dias|2 dias)\b/.test(title)) return null;
    const one = registrationSlugs(a,race.year), two = registrationSlugs(b,race.year);
    if (one.size > 1 || two.size > 1 || (one.size && two.size && !one.has([...two][0]))) return null;
    return official;
}
// Only the suffix matching the actual edition year is optional. Do not strip
// round numbers, distances or other years from the registration page.
const editionSlug = (link, year) => {
    let slug = link?.match(/^https:\/\/(?:www\.)?stopandgo\.net\/events\/([\w-]+)\/?(?:[?#].*)?$/i)?.[1];
    while (slug?.endsWith('-' + year)) slug = slug.slice(0, -5);
    return slug;
};
function registrationSlugs(event, year) {
    let extras = event.extraLinks;
    if (typeof extras === 'string') {
        try { extras = JSON.parse(extras); } catch { extras = []; }
    }
    const links = [event.link, ...(Array.isArray(extras) ? extras.map(item => item?.link) : [])];
    return new Set(links.filter(link => typeof link === 'string').map(link => editionSlug(link, year)).filter(Boolean));
}

// An already merged organizer listing can expose only the organizer URL
// after public projection. Require the exact edition slug on both hosts.
function sharedGranfondoPage(a,b,year) {
    const organizer=a.id?.startsWith('cabreira-')?a:b;
    const federation=organizer===a?b:a;
    if(!organizer.id?.startsWith('cabreira-')||!federation.id?.startsWith('fpc-')||
        ![a,b].every(row=>hasFpc(row)&&row.tag==='Granfondo'&&row.ambito==='Prova Aberta'&&!row.escaloes?.length))return false;
    const slug=organizer.link?.match(/^https:\/\/(?:www\.)?cabreirasolutions\.com\/evento\/([\w-]+)\/?$/i)?.[1];
    if(!slug?.endsWith('-'+year))return false;
    const base=slug.slice(0,-5);
    if(!base.includes('granfondo')||base!==editionSlug(federation.link,year))return false;
    return [a,b].every(row=>[...registrationSlugs(row,year)].every(s=>s===base));
}

// Require stronger evidence before writing than when grouping records for display.
// A pair of official FPC rows can represent different classifications of one race.
function alentejoRevision(a,b) {
    return [a.id,b.id].sort().join('|') === 'fpc-volta-ao-alentejo-17-MAR-2027-a-21-MAR-2027|fpc-volta-ao-alentejo-18-MAR-2027-a-21-MAR-2027' &&
        [a,b].every(item => item.source === 'FPC' && literal(item.title) === 'volta ao alentejo' &&
            ['17 MAR 2027 a 21 MAR 2027','18 MAR 2027 a 21 MAR 2027'].includes(item.date));
}
export function isIngestionAlias(stored, incoming, season) {
    if (/Quarentena/.test(stored.source + incoming.source)) return false;
    if (alentejoRevision(stored,incoming) || isOfficialRevision(stored,incoming,season)) return true;
    if (stored.id?.startsWith('fpc-') && incoming.id?.startsWith('fpc-')) return false;
    if (officialRaceDay(stored,incoming)) return true;
    const weekend = verifiedWeekend(incoming);
    if (weekend && weekend === verifiedWeekend(stored)) return true;
    if (!stored.sortDate || !incoming.sortDate) return false;
    const date = new Date(incoming.sortDate);
    if (!Number.isFinite(date.getTime()) || new Date(stored.sortDate).getTime() !== date.getTime()) return false;
    if (stored.ambito && incoming.ambito && stored.ambito !== incoming.ambito) return false;
    return samePublishedEdition(stored, incoming, date.toISOString().slice(0, 10), true);
}

export function samePublishedEdition(a,b,day,forStorage = false) {
    if (!a.source || !b.source || /Quarentena/.test(a.source + b.source)) return false;
    if (alentejoRevision(a,b)) return true;
    const weekend = verifiedWeekend(a);
    if (weekend && weekend === verifiedWeekend(b)) return true;
    const year = day.slice(0,4);
    const title = event => simpleTitle(event,year);
    const first = title(a), second = title(b);
    const pair = [first,second].sort().join('|');
    const location = venue(a);
    const samePlace = knownVenue(location) && location === venue(b);
    const official = a.source.includes('FPC') && b.source.includes('FPC');
    const bothFpc = a.id?.startsWith('fpc-') && b.id?.startsWith('fpc-');
    // The organizer identifies the inaugural UCI edition as the 12th Douro
    // Granfondo. Preserve separate source rows and combine only in the UI.
    if(!forStorage&&day==='2027-05-01'&&pair==='douro granfondo|uci love tiles douro granfondo'&&
        [a.id,b.id].sort().join('|')==='fpc-douro-granfondo-09-MAI-2027|stopandgo-uci-love-tiles-douro-granfondo-2027'){
        return [a,b].every(row=>eventDateDisplay(row).start===day&&eventDateDisplay(row).end==='2027-05-02');
    }
    let match = false;
    if (bothFpc && official) {
        // These two published 2027 FPC pairs differ only in the competition label.
        match = (day === '2027-11-07' && samePlace && location === 'ourique' && pair === 'alentejo gravel|uci alentejo gravel') ||
            (day === '2027-07-31' && location === venue(b) && pair === 'campeonato nacional de paraciclismo|campeonatos nacionais paraciclismo');
        if (match && (a.escaloes?.length || b.escaloes?.length)) return false;
    } else if (official && day === '2027-02-27' && pair === 'granfondo leiria region - terras de sico|uci granfondo leiria region') {
        match = [location, venue(b)].sort().join('|') === 'leiria|pombal';
    } else if (!bothFpc && samePlace && first.length > 5 && (forStorage || (a.ambito || '') === (b.ambito || ''))) {
        const one = registrationSlugs(a,year), two = registrationSlugs(b,year);
        const samePage = [...one].some(slug => two.has(slug));
        if (forStorage && (one.size > 1 || two.size > 1 || (one.size && two.size && !samePage))) return false;
        const federationAndOrganizer = (hasFpc(a) || hasFpc(b)) && (a.source === 'FPC') !== (b.source === 'FPC');
        match = ((samePage || sharedGranfondoPage(a,b,year)) && first === second) || (federationAndOrganizer &&
            (first === second || (day === '2027-03-14' && pair === 'viana granfondo|viana granfondo by ktm')));
    }
    if (!match || hasIncompatibleDisciplines(a,b)) return false;
    const left = eventDateDisplay(a), right = eventDateDisplay(b);
    return left.start === day && right.start === day && left.end === right.end;
}
