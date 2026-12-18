import { eventDateDisplay } from '../../utils/eventDateDisplay.js';
import { hasIncompatibleDisciplines } from './eventMatcher.js';
import { verifiedWeekend } from './raceWeekend.js';

const literal = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .toLowerCase().replace(/’/g,"'").replace(/\s+/g,' ').trim();
const venue = event => literal(event.distrito || event.details).replace(/,\s*portugal$/, '');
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

// Require stronger evidence before writing than when grouping records for display.
// A pair of official FPC rows can represent different classifications of one race.
function alentejoRevision(a,b) {
    return [a.id,b.id].sort().join('|') === 'fpc-volta-ao-alentejo-17-MAR-2027-a-21-MAR-2027|fpc-volta-ao-alentejo-18-MAR-2027-a-21-MAR-2027' &&
        [a,b].every(item => item.source === 'FPC' && literal(item.title) === 'volta ao alentejo' &&
            ['17 MAR 2027 a 21 MAR 2027','18 MAR 2027 a 21 MAR 2027'].includes(item.date));
}
export function isIngestionAlias(stored, incoming) {
    if (alentejoRevision(stored,incoming)) return true;
    if (stored.id?.startsWith('fpc-') && incoming.id?.startsWith('fpc-')) return false;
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
    } else if (!bothFpc && samePlace && first.length > 5 && (forStorage || a.ambito === b.ambito)) {
        const one = registrationSlugs(a,year), two = registrationSlugs(b,year);
        const samePage = [...one].some(slug => two.has(slug));
        if (forStorage && (one.size > 1 || two.size > 1 || (one.size && two.size && !samePage))) return false;
        const federationAndOrganizer = official && (a.source === 'FPC') !== (b.source === 'FPC');
        match = (samePage && first === second) || (federationAndOrganizer &&
            (first === second || (day === '2027-03-14' && pair === 'viana granfondo|viana granfondo by ktm')));
    }
    if (!match || hasIncompatibleDisciplines(a,b)) return false;
    const left = eventDateDisplay(a), right = eventDateDisplay(b);
    return left.start === day && right.start === day && left.end === right.end;
}
