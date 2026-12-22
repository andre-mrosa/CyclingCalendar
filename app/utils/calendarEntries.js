import { detectRaceDate } from './detectRaceDate.js';
import { isCancelled } from './planning.js';

export function calendarEntry(item) {
    if (!item?.start || item.status === 'cancelled') return null;
    return {
        start: item.start.date || item.start.dateTime || null,
        end: item.end?.date || item.end?.dateTime || null,
        allDay: !!item.start.date,
        reminderMinutes: item.reminders?.useDefault === false
            ? (item.reminders.overrides || []).map(reminder => reminder.minutes).filter(Number.isFinite) : null,
        title: item.summary || '',
        registrationPrecision:item.extendedProperties?.private?.registrationPrecision||null,
    };
}

// Apply only a provider-confirmed write. Leave entries for other races and
// registration reminders intact, including concurrent additions.
export function calendarAfterWrite(current, { id, entry, googleEventId, calendar, removed = [] }) {
    const ids = new Set(current?.markedEventIds || []);
    const entries = { ...current?.markedEntries };
    const dates = { ...current?.markedDates };
    const deleted = new Set(removed);
    for (const key of deleted) {
        ids.delete(key);
        delete entries[key];
    }
    for (const [day, value] of Object.entries(dates)) {
        if (deleted.has(value.eventId)) delete dates[day];
    }
    if (id) {
        ids.add(id);
        if (entry?.start) {
            entries[id] = entry;
            dates[entry.start.slice(0,10)] = {eventId:id, title:entry.title, googleEventId};
        }
    }
    return {...current, success:true, signedIn:true, calendar:calendar || current?.calendar,
        markedEventIds:[...ids], markedEntries:entries, markedDates:dates};
}

// Build from the whole collection before the visible month, search and
// discipline filters. Unlinked accounts and guest bookmarks count as well.
export function plannedEntries(events, statusFor, google = {}) {
    const entries = new Map(Object.entries(google));
    for (const event of events) {
        const ids=[event.id,...(event._allIds||[])].map(String);
        if(isCancelled(event)) {
            for(const id of ids)entries.delete(id);
            continue;
        }
        if(!statusFor(event))continue;
        const dates=detectRaceDate(event);
        if(!dates)continue;
        // A saved race can have a newer published date than its Google copy.
        // Retain both commitments without ever comparing it to its own aliases.
        entries.set(event,{eventId:String(event.id),start:dates.raceDateISO,end:dates.raceEndDateISO,title:event.title});
    }
    return entries;
}

export function findCalendarConflict(event, entries = {}) {
    if (!event || isCancelled(event)) return { hasConflict: false };
    const dates = detectRaceDate(event);
    if (!dates) return { hasConflict: false };
    const ids = new Set([event.id, ...(event._allIds || [])].map(String));
    for (const [key, entry] of entries instanceof Map ? entries : Object.entries(entries)) {
        if(!entry)continue;
        const id=entry.eventId||key;
        if (ids.has(id) || /[_-]reg_(open|close)$/.test(id) || isCancelled({ title: entry.title })) continue;
        const start = entry.start?.slice(0, 10);
        let end = entry.end?.slice(0, 10) || start;
        if (entry.allDay && end && end>start) {
            const last = new Date(end + 'T00:00:00Z');
            last.setUTCDate(last.getUTCDate() - 1);
            if (Number.isFinite(last.getTime())) end = last.toISOString().slice(0, 10);
        }
        if (start && end && start <= dates.raceEndDateISO && end >= dates.raceDateISO) {
            return { hasConflict: true, conflictingTitle: entry.title, date: start>dates.raceDateISO?start:dates.raceDateISO };
        }
    }
    return { hasConflict: false };
}
