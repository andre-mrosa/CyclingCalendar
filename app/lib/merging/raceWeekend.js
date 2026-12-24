import { detectRaceDate } from '../../utils/detectRaceDate.js';
import { matchingLocality } from '../publishedVenue.js';

// Confirmed starts. A listing may include Saturday's race office, while
// another lists only Sunday. Never infer this from adjacent dates alone.
const weekends = [
    // https://cabreirasolutions.com/evento/granfondo-medio-tejo-2027/?tab=regulamento
    { start:'2027-05-22', race:'2027-05-23', label:'23 MAI 2027', places:['tomar'],
        slugs:['granfondo-medio-tejo','grandfondo-medio-tejo'], names:['granfondo medio tejo','grandfondo medio tejo'] },
    // https://bikeservice.pt/pt/
    { start:'2027-07-10', race:'2027-07-11', label:'11 JUL 2027', places:['ourem'],
        slugs:['ourem-fatima-granfondo'], names:['ourem fatima granfondo','bikeservice granfondo'] },
    { start:'2026-09-19', race:'2026-09-20', label:'20 SET 2026', places:['moncao','viana do castelo'],
        slugs:['moncao-e-melgaco-gf'], names:['moncao e melgaco gf','moncao e melgaco granfondo'] },
];
const calendar = new Map(weekends.flatMap(item => [[item.start,item],[item.race,item]]));
const text = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ');

export function verifiedWeekend(event) {
    const date = event.sortDate;
    const day = date instanceof Date ? (Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)) : date?.slice?.(0,10);
    const weekend = calendar.get(day);
    if (!weekend || event.source?.includes('Quarentena') || (event.ambito && event.ambito !== 'Prova Aberta')) return null;
    if (event.tag && !['Estrada','Granfondo'].includes(event.tag)) return null;
    const slug = event.link?.match(/^https:\/\/(?:www\.)?stopandgo\.net\/events\/([\w-]+)/i)?.[1];
    if (slug && !weekend.slugs.some(base => slug === base || slug === base + '-' + day.slice(0,4))) return null;
    const title = text(event.title);
    const place = text(matchingLocality(event) || event.details).replace(/,\s*portugal$/, '');
    if (!weekend.places.includes(place) || !weekend.names.some(name => title === name || title === name + ' ' + day.slice(0,4))) return null;
    const dates = detectRaceDate(event);
    return dates?.raceDateISO === day && dates.raceEndDateISO === weekend.race ? weekend : null;
}

export function withRaceDay(event) {
    // Narrow corrections for two obsolete 2027 federation dates. Keep the
    // original IDs for favorites and stop applying the correction on revision.
    // https://trans-madeira.com/ (2027 registration dates)
    if(event.source==='FPC'&&event.id==='fpc-trans-madeira-summer-2027-17-MAI-2027-a-22-MAI-2027'&&
        text(event.title)==='trans madeira summer 2027'&&event.date==='17 MAI 2027 a 22 MAI 2027'){
        const iso='2027-05-24T00:00:00.000Z';
        return {...event,date:'24 MAI 2027 a 29 MAI 2027',sortDate:event.sortDate instanceof Date?new Date(iso):iso};
    }
    // https://bikeservice.pt/event/douro-granfondo/regulamento-douro-granfondo/
    // The time trial and the road race both count. Friday is check-in only.
    if(event.source==='FPC'&&event.id==='fpc-douro-granfondo-09-MAI-2027'&&
        text(event.title)==='douro granfondo'&&event.date==='09 MAI 2027'){
        const iso='2027-05-01T00:00:00.000Z';
        return {...event,date:'01 MAI 2027 a 02 MAI 2027',sortDate:event.sortDate instanceof Date?new Date(iso):iso};
    }
    // The FPC changed the start date, which also changed the scraper ID.
    // https://www.uci.org/competition-details/2027/ROA/81134
    if (event.id === 'fpc-volta-ao-alentejo-17-MAR-2027-a-21-MAR-2027' &&
        event.date === '17 MAR 2027 a 21 MAR 2027' && event.source === 'FPC') {
        const iso = '2027-03-18T00:00:00.000Z';
        return {...event, date:'18 MAR 2027 a 21 MAR 2027', sortDate:event.sortDate instanceof Date ? new Date(iso) : iso};
    }
    const weekend = verifiedWeekend(event);
    if (!weekend) return event;
    const iso = weekend.race + 'T00:00:00.000Z';
    return { ...event, date:weekend.label, sortDate:event.sortDate instanceof Date ? new Date(iso) : iso, tag:'Granfondo' };
}
