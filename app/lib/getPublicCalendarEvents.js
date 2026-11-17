import { unstable_cache } from 'next/cache';
import { cache } from 'react';
import { prisma } from './db.js';
import { CALENDAR_SOURCES } from './calendarSources.js';
import { queryCalendarList, queryPublicEvent } from './calendarListQuery.js';
import { mergeEvents } from '../utils/mergeEvents.js';

const catalogueCacheOptions = { revalidate: 60, tags: ['calendar-events'] };

// Surface database failures as errors, never as a successful empty catalogue.
// Used by request-time metadata that must not retain renamed or removed URLs.
export async function getPublicCalendarEventsFresh(years = [], sources = CALENDAR_SOURCES) {
    const events = await queryCalendarList(prisma, years, sources);
    return JSON.parse(JSON.stringify(events));
}
export const getPublicCalendarEvents = unstable_cache(
    getPublicCalendarEventsFresh,
    ['calendar-trust-v1'],
    catalogueCacheOptions
);

export const getDiscoveryEvents = unstable_cache(
    async () => {
        const events = mergeEvents(await getPublicCalendarEventsFresh());
        // Keep the shared cache entry small, even when the archive grows.
        return events.map(({ id, title, date, sortDate, tag, regiao, distrito, source }) =>
            ({ id, title, date, sortDate, tag, regiao, distrito, source }));
    },
    ['calendar-discovery-v1'],
    catalogueCacheOptions
);

export const getPublicEvent = cache(async id => queryPublicEvent(prisma, id, CALENDAR_SOURCES));
