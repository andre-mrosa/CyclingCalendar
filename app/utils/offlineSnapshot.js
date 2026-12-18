import { toPublicEvent } from '../lib/publicEvent.js';
import { eventDateDisplay } from './eventDateDisplay.js';
import { getEventDiscipline, isStageRace } from './eventClassifier.js';
import { eventPath } from '../lib/eventDiscovery.js';
import { cleanOfflineRows,cleanOfflineRegistrations, OFFLINE_CATALOGUE_KEY, OFFLINE_PERSONAL_KEY } from '../../public/offline-model.js';
import {calendarMilestones} from './calendarMilestones.js';

export function saveOfflineCatalogue(storage, events, now = new Date(), {season, sources} = {}) {
    const rows = events.flatMap(record => {
        const event = toPublicEvent(record);
        if (!event) return [];
        const dates = eventDateDisplay(event);
        return { id: event.id, title: event.title, date: event.date, start: dates.start, end: dates.end, month:dates.precision==='month'?dates.key:'', location: event.distrito, discipline: getEventDiscipline(event), scope: event.ambito, source: event.source, aliases: record._allIds || [], path: eventPath(event), stage: isStageRace(event) };
    });
    // A season refresh cannot establish removals in a previously downloaded archive.
    // Keep only older public rows from the same source selection, without duplicate aliases.
    const selection = sources?.join(',');
    if (season && selection) {
        try {
            const previous = JSON.parse(storage.getItem(OFFLINE_CATALOGUE_KEY));
            if (previous?.schema === 1 && previous.selection === selection) {
                const seen = new Set(rows.flatMap(row => [row.id, ...row.aliases]));
                for (const row of cleanOfflineRows(previous.events)) {
                    const year = Number((row.end || row.start || row.month || '').slice(0,4));
                    if (year > 0 && year < season && ![row.id,...(row.aliases || [])].some(id=>seen.has(id))) rows.push(row);
                }
            }
        } catch { /* Discard malformed local data. */ }
    }
    try { storage.setItem(OFFLINE_CATALOGUE_KEY, JSON.stringify({ schema: 1, selection, updatedAt: now.toISOString(), events: cleanOfflineRows(rows) })); return true; } catch { return false; }
}
export function saveOfflinePersonal(storage, scope, events, statusFor, isMarked,calendarEntries) {
    try {
        let previous; try { previous = JSON.parse(storage.getItem(OFFLINE_PERSONAL_KEY)); } catch {}
        const entries = new Map(previous?.scope === scope && previous?.schema === 1 && Array.isArray(previous.entries) ? previous.entries.filter(row => Array.isArray(row) && typeof row[0] === 'string' && ['interested','going','registered'].includes(row[1])).map(row => [row[0], [row[0], row[1], row[2] === true]]) : []);
        for (const event of events) {
            for (const id of [event.id, ...(event._allIds || [])]) entries.delete(id);
            const status = statusFor(event);
            if (['interested', 'going', 'registered'].includes(status)) entries.set(event.id, [event.id, status, isMarked(event.id, 'event', event._allIds || [])]);
        }
        const registrations=calendarEntries?calendarMilestones(events,calendarEntries).map(item=>({id:item.id,eventId:item.event?.id||'',title:item.title,day:item.day,time:item.time,kind:item.kind,estimated:item.estimated})):previous?.scope===scope?previous.registrations:[];
        storage.setItem(OFFLINE_PERSONAL_KEY, JSON.stringify({ schema: 1, scope, entries: [...entries.values()].slice(0, 10000),registrations:cleanOfflineRegistrations(registrations) })); return true;
    } catch { return false; }
}
