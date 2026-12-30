import { platformEventUrl } from '../lib/publicEvent.js';
import { eventDateDisplay } from './eventDateDisplay.js';
import { eventsInPeriod } from './calendarPresentation.js';
import { cleanLocation } from './eventLocation.js';
import { getEventDiscipline } from './eventClassifier.js';
import { isCancelled } from './planning.js';

// Presentation only: keep unknown dates available without putting them on a date.
export function monthCollection(events, month, day, includeUnknown = false) {
    const dated = eventsInPeriod(events, month, day);
    return includeUnknown && month && !day ? [...dated, ...events.filter(event => eventDateDisplay(event).key==='unknown')] : dated;
}
export function calendarResults(events, view, calendarMonth, selectedMonth, day) {
    if (view === "list" && !selectedMonth && !day) return events;
    return monthCollection(events, calendarMonth, day, !selectedMonth);
}
export function nextPersonalEvent(events, today, statusFor) {
    return events.filter(event => statusFor(event) && !isCancelled(event) && (eventDateDisplay(event).end || eventDateDisplay(event).start) >= today)
        .sort((a, b) => eventDateDisplay(a).start.localeCompare(eventDateDisplay(b).start))[0] || null;
}
export function publishedLocationOptions(events) {
    const values = new Map();
    for (const event of events) {
        const value = cleanLocation(event.distrito);
        if (!value) continue;
        // Collapse punctuation/case variants, preserving accents and source labels.
        // We cannot establish municipal boundaries or correct a place from its name.
        const key = value.toLocaleLowerCase('pt-PT').replace(/[-–—,;]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (!values.has(key)) values.set(key, value);
    }
    return [...values.values()].sort((a, b) => a.localeCompare(b, 'pt-PT'));
}
export function calendarReturnPath(value) {
    try {
        if (typeof value !== 'string' || value.length > 20000) return '/';
        const url = new URL(value, 'https://cyclingcalendar.pt');
        return url.origin === 'https://cyclingcalendar.pt' && /^\/(?:minhas-provas|favoritos|agenda|nacionais|internacionais|regionais|tacas|lazer)?$/.test(url.pathname) ? url.pathname + url.search + (url.searchParams.get('plan')==='editions' && url.hash.startsWith('#id=') ? url.hash : '') : '/';
    } catch { return '/'; }
}
// A direct link still opens the original source record. Resolve the same
// calendar identifiers used by the list, without replacing that record.
export function withCalendarAliases(event, catalogue) {
    const edition = catalogue.find(row => row.id === event.id || row._allIds?.includes(event.id));
    if (!edition?._allIds?.length) return event;
    const dates = edition.date && edition.sortDate ? { date:edition.date, sortDate:edition.sortDate } : {};
    const result={ ...event, ...dates, _allIds: [...new Set([event.id, ...edition._allIds])] };
    const platform = platformEventUrl(edition.link);
    if (platform) result.link = platform;
    if(edition.raceFacts&&edition.raceFacts.day===eventDateDisplay(result).start&&
        (!result.raceFacts||Date.parse(edition.raceFacts.checkedAt)>Date.parse(result.raceFacts.checkedAt))){
        result.raceFacts=edition.raceFacts;
    }
    return result;
}
export function upcomingRelatedEvents(event, catalogue, today, limit = 3) {
    const discipline = getEventDiscipline(event);
    if (!discipline) return [];
    const ownIds = new Set([event.id, ...(event._allIds || [])]);
    const seen = new Set();
    return catalogue.filter(other => {
        const ids = [other.id, ...(other._allIds || [])];
        if (ids.some(id => ownIds.has(id) || seen.has(id))) return false;
        const dates = eventDateDisplay(other);
        if (!dates.start || (dates.end || dates.start) < today || getEventDiscipline(other) !== discipline) return false;
        ids.forEach(id => seen.add(id));
        return true;
    }).sort((a, b) => eventDateDisplay(a).start.localeCompare(eventDateDisplay(b).start)).slice(0, limit);
}
