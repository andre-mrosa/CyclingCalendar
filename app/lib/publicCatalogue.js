import { gzipSync, gunzipSync } from 'node:zlib';
import { queryCalendarList } from './calendarListQuery.js';
import { CALENDAR_SOURCES, selectCalendarSources } from './calendarSources.js';
import { buildEditionIndex } from '../utils/editionIndex.js';
import { mergeEvents } from '../utils/mergeEvents.js';
import { eventDateDisplay } from '../utils/eventDateDisplay.js';
import { eventPath, availableCollections, DISCIPLINES, REGIONS, collectionPath } from './eventDiscovery.js';
import { availableMonths } from './calendarMonths.js';
import { lisbonWallClock } from '../utils/planning.js';
import { PUBLIC_PAGES } from './seo.js';

// Version the format and the public-field allowlist together. Store only projected
// public facts in private operational rows, excluded from the log viewer/cleanup.
const key = name => 'operational-catalogue-v1-' + name;
// Invalidate earlier projections without reviewed edition references.
const stamp = (name, version) => 'public-links-v6:' + name + ':' + version;
export async function revision(db) {
    // PostgreSQL row versions include edits, removals and quarantine transitions,
    // even for an administrative edit that doesn't update the timestamp.
    const [row] = await db.$queryRaw`SELECT md5(string_agg("id" || ':' || xmin::text, ',' ORDER BY "id")) AS version FROM "Event"`;
    return row.version;
}
export function discoveryRows(events) {
    return projectDiscovery(mergeEvents(events));
}
function projectDiscovery(events) {
    return events.map(({ id,title,date,sortDate,tag,regiao,distrito,source,temporalEvidence }) =>
        ({ id,title,date,sortDate,tag,regiao,distrito,source,temporalEvidence }));
}
export function sitemapPaths(events) {
    return [...new Set([...PUBLIC_PAGES.map(([path])=>path),
        ...availableCollections(events,DISCIPLINES).map(item=>collectionPath('modalidades',item)),
        ...availableCollections(events,REGIONS).map(item=>collectionPath('regioes',item)),
        '/calendarios', ...availableMonths(events).map(item=>collectionPath('meses',item)),
        ...events.map(eventPath)])];
}

export async function publishCatalogue(db) {
    const version = await revision(db);
    const events = await queryCalendarList(db, [], CALENDAR_SOURCES);
    if (!version || !events.length) throw Error('Catálogo sem provas públicas');
    const today = lisbonWallClock().slice(0,10);
    const editions = mergeEvents(events);
    const upcoming = editions.filter(event => {
        const dates = eventDateDisplay(event);
        return (dates.end || dates.start || dates.periodEnd) >= today;
    });
    const data = { events:{events, index:buildEditionIndex(events, editions)}, discovery: projectDiscovery(editions), upcoming,
        sitemap: { month: today.slice(0,7), paths: sitemapPaths(editions) } };
    const writes = Object.entries(data).map(([name,value]) => {
        const id = key(name);
        const row = {source:'SYSTEM',level:'INFO',message:stamp(name, version),createdAt:new Date(),
            details:gzipSync(JSON.stringify(value)).toString('base64')};
        return db.systemLog.upsert({where:{id},create:{id,...row},update:row});
    });
    // The final GitHub step coalesces all publications into one CDN refresh.
    const id = key('pending-refresh');
    const pending = {source:'SYSTEM',level:'INFO',message:stamp('events',version),details:null,createdAt:new Date()};
    writes.push(db.systemLog.upsert({where:{id},create:{id,...pending},update:pending}));
    if (version !== await revision(db)) throw Error('Catálogo alterado durante a publicação');
    await db.$transaction(writes);
    return { events: events.length, discovery: data.discovery.length, upcoming: upcoming.length };
}

export async function readCatalogue(db, name, {version:knownVersion, download = false} = {}) {
    if (!db.$queryRaw) return null;
    const version = knownVersion ?? await revision(db);
    if (!version) return null;
    const row = await db.systemLog.findUnique({where:{id:key(name)},select:{message:true,details:true}});
    if (row?.message !== stamp(name, version)) return null;
    try {
        const data = JSON.parse(gunzipSync(Buffer.from(row.details,'base64'),{maxOutputLength:16*1024*1024}));
        if (name !== 'events') return data;
        const snapshot = Array.isArray(data) ? {events:data} : data;
        if (!Array.isArray(snapshot.events)) return null;
        return download ? snapshot : snapshot.events;
    } catch { return null; }
}

export async function catalogueList(db, years, sources) {
    const events = await readCatalogue(db,'events');
    if (!events) return queryCalendarList(db,years,sources);
    const selected = selectCalendarSources(events,sources);
    return years.length ? selected.filter(event=>years.some(year=>
        event.date.includes(year) || event.sortDate?.startsWith(year + '-'))) : selected;
}
