import { unstable_cache } from 'next/cache';
import { cache } from 'react';
import { prisma } from './db.js';
import { CALENDAR_SOURCES } from './calendarSources.js';
import { queryCalendarList, queryPublicEvent } from './calendarListQuery.js';
import { readCatalogue, discoveryRows, catalogueList } from './publicCatalogue.js';
import { lisbonWallClock } from '../utils/planning.js';
import { buildEditionIndex, restoreEditions } from '../utils/editionIndex.js';
import { mergeEvents } from '../utils/mergeEvents.js';

const catalogueCacheOptions = { revalidate: 300, tags: ['calendar-events'] };
const pageEvents = unstable_cache(
    async () => await readCatalogue(prisma, 'events', {download:true}) ?? {events:await getPublicCalendarEventsFresh()},
    ['public-season-pages-v2'], { ...catalogueCacheOptions, revalidate:1800 }
);

// Surface database failures as errors, never as a successful empty catalogue.
// Used by request-time metadata that must not retain renamed or removed URLs.
export async function getPublicCalendarEventsFresh(years = [], sources = CALENDAR_SOURCES) {
    const events = await queryCalendarList(prisma, years, sources);
    return JSON.parse(JSON.stringify(events));
}
export const getPublicCalendarEvents = unstable_cache(
    async (years = [], sources = CALENDAR_SOURCES) => catalogueList(prisma, years, sources),
    ['calendar-trust-v3'],
    catalogueCacheOptions
);

export const getDiscoveryEvents = unstable_cache(
    async () => await readCatalogue(prisma, 'discovery') ?? discoveryRows(await getPublicCalendarEventsFresh()),
    ['calendar-discovery-v6'],
    { ...catalogueCacheOptions, revalidate: 21600 }
);

const upcoming = async () => await readCatalogue(prisma, 'upcoming') ?? mergeEvents(await getPublicCalendarEventsFresh());
// Notifications retain their independent five-minute freshness window.
export const getUpcomingForPages = unstable_cache(upcoming, ['upcoming-pages-v1'],
    { ...catalogueCacheOptions, revalidate: 21600 });
export const getUpcomingCatalogue = unstable_cache(
    upcoming, ['upcoming-calendar-v4'], catalogueCacheOptions
);

export const getSitemapPublication = () => readCatalogue(prisma, 'sitemap');

export async function getPublicSeason() {
    const year = lisbonWallClock().slice(0,4);
    const {events:all, index} = await pageEvents();
    const availableYears = [...new Set(all.map(event => event.sortDate?.slice(0,4) || event.date.match(/20\d\d/)?.[0]).filter(Boolean))].sort();
    const events = all.filter(event => !event.sortDate || event.sortDate.slice(0,4) >= year || event.date.includes(year));
    const editions = restoreEditions(events,index) ?? mergeEvents(events);
    return { events, availableYears, editions, initialIndex:buildEditionIndex(events, editions) };
}

export const getPublicEvent = cache(async id => queryPublicEvent(prisma, id, CALENDAR_SOURCES));
