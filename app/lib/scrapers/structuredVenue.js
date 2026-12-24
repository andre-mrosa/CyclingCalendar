import { locationKey, publicVenue } from '../publishedVenue.js';
import { eventDateDisplay } from '../../utils/eventDateDisplay.js';

const months = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];

// Cabreira publishes an explicit starting zone in the regulation. Require
// the same day's race declaration, town and edition. Do not retain prose.
export function regulationVenue($, event) {
    const {start,end} = eventDateDisplay(event);
    if (event.source !== 'Cabreira' || !start || start !== end || !event.details) return null;
    const [year,month,day] = start.split('-');
    const text = $('body').clone().find('script,style,footer,nav,aside').remove().end()
        .text().replace(/\s+/g,' ').trim();
    const date = Number(day)+' de '+months[Number(month)-1]+' de '+year;
    const declaration = /(?:realizad[ao]|realiza-se|realizar-se-á) no dia (\d{1,2} de [a-zç]+ de 20\d\d)/giu;
    const dates = [...text.matchAll(declaration)].map(m=>m[1].replace(/^0/,'').toLowerCase());
    if (!dates.length || dates.some(d=>d!==date) || !event.title) return null;
    // The heading can omit the edition year. In that case the organizer's
    // canonical slug must reproduce the whole heading and the dated year.
    const years = event.title.match(/\b20\d\d\b/g) || [];
    if (years.some(y=>y!==year)) return null;
    if (!years.length && locationKey(event.link?.split('/').filter(Boolean).at(-1)) !== locationKey(event.title+' '+year)) return null;
    const zone = /zona de partida situada em\s+([^,|<>]{3,70}),\s*([^,|<>]{2,45})\s*\|/giu;
    const starts = [...text.matchAll(zone)];
    if (starts.length !== 1 || /(?:partida alternativa|alteração d[ao] (?:local|zona) de partida|partida provisória)/iu.test(text)) return null;
    const [,name,place] = starts[0];
    const town = place.trim();
    if (locationKey(town)!==locationKey(event.details.replace(/,\s*Portugal$/i,''))) return null;
    const distrito = name.trim()+', '+town;
    // The start must also appear in the opening announcement, independently
    // of the podium, race office, parking and finish location.
    const announcement = text.match(/terá início às \d{1,2}[h:]\d{2} em ([^|]{2,140})\|/iu);
    if (!announcement || locationKey(announcement[1])!==locationKey(town+', em '+distrito)) return null;
    return publicVenue({...event,distrito}) ? distrito : null;
}

// Reuse the HTML already parsed by each importer. Read only Event nodes
// belonging to this edition, never an Organization, related race or map.
export function structuredVenue($, event) {
    const {start,end} = eventDateDisplay(event);
    if (!start || !event.date || !event.title || !event.details) return null;
    const nodes = [];
    for (const script of $('script[type="application/ld+json"]').toArray()) {
        const text = $(script).html();
        if (!text || text.length > 200000) continue;
        let parsed;
        try { parsed = JSON.parse(text); } catch { continue; }
        for (const node of [parsed].flat()) {
            nodes.push(node);
            if (Array.isArray(node?.['@graph'])) nodes.push(...node['@graph']);
            if (node?.mainEntity) nodes.push(node.mainEntity);
        }
    }
    const matches = nodes.filter(node => [node?.['@type']].flat().some(t => t === 'SportsEvent' || t === 'Event')
        && typeof node.name === 'string' && locationKey(node.name) === locationKey(event.title));
    if (matches.length !== 1) return null;
    const race = matches[0];
    const day = value => typeof value === 'string' && /^20\d{2}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?)?$/.test(value) ? value.slice(0,10) : null;
    if (day(race.startDate) !== start || day(race.endDate ?? race.startDate) !== end) return null;
    if (race.eventStatus && !/^(?:https?:\/\/schema\.org\/)?EventScheduled$/.test(race.eventStatus)) return null;
    if (race.eventAttendanceMode && !/^(?:https?:\/\/schema\.org\/)?OfflineEventAttendanceMode$/.test(race.eventAttendanceMode)) return null;
    const place = race.location, address = place?.address;
    if (place?.['@type'] !== 'Place' || address?.['@type'] !== 'PostalAddress') return null;
    const country = address.addressCountry?.name ?? address.addressCountry;
    if (typeof country !== 'string' || !/^(?:PT|Portugal)$/i.test(country)) return null;
    const fields = [place.name,address.streetAddress,address.addressLocality];
    if (fields.some(value => typeof value !== 'string' || !value.trim() || /[,\r\n]/.test(value))) return null;
    const [name,road,town] = fields.map(value=>value.trim());
    const location = event.details.split(',').map(p=>p.trim());
    if (locationKey(location[0]) !== locationKey(town) || location.length > 2 ||
        (location[1] && !['portugal','pt',locationKey(address.addressRegion)].includes(locationKey(location[1])))) return null;
    const distrito = [name,road,town,'Portugal'].join(', ');
    return publicVenue({...event,distrito}) ? distrito : null;
}
