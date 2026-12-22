import { eventDateDisplay } from './eventDateDisplay.js';

export function formatCalendarDateRange(start, end, language = 'pt') {
    // ICU versions differ in their use of thin/non-breaking spaces around ranges.
    // Keep the server HTML and browser hydration text identical.
    const formatter=new Intl.DateTimeFormat(language,{dateStyle:'long',timeZone:'UTC'});
    const first=new Date(`${start}T00:00:00Z`),last=new Date(`${end || start}T00:00:00Z`);
    const text=formatter.formatRange?formatter.formatRange(first,last):
        formatter.format(first)+(end&&end!==start?' – '+formatter.format(last):'');
    return text.replace(/\s+/gu, ' ');
}

// Some sources publish shouting capitals. Keep mixed-case names and race acronyms intact.
export function formatEventTitle(title) {
    if (!title || title !== title.toLocaleUpperCase('pt-PT')) return title;
    const acronyms = new Set(['BTT', 'BMX', 'UCI', 'FPC', 'XCO', 'XCM', 'XCC', 'XCE', 'DH', 'MTB', 'EPX', 'CDN']);
    const connectors = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'a', 'o']);
    let wordIndex = 0;
    return title.replace(/\p{L}+/gu, word => {
        const index = wordIndex++;
        if (acronyms.has(word)) return word;
        const lower = word.toLocaleLowerCase('pt-PT');
        return index > 0 && connectors.has(lower) ? lower : lower.charAt(0).toLocaleUpperCase('pt-PT') + lower.slice(1);
    });
}

export function shiftMonth(month, delta) {
    const [year, number] = month.split('-').map(Number);
    const date = new Date(Date.UTC(year, number - 1 + delta, 1));
    return date.toISOString().slice(0, 7);
}

export function monthDays(month) {
    const [year, number] = month.split('-').map(Number);
    const offset = (new Date(Date.UTC(year, number - 1, 1)).getUTCDay() + 6) % 7;
    const count = new Date(Date.UTC(year, number, 0)).getUTCDate();
    return Array.from({ length: Math.ceil((offset + count) / 7) * 7 }, (_, index) => {
        const day = index - offset + 1;
        return day < 1 || day > count ? null : `${month}-${String(day).padStart(2, '0')}`;
    });
}

export function eventOccursOn(event, day) {
    const { start, end } = eventDateDisplay(event);
    return Boolean(start && start <= day && (end || start) >= day);
}

// Parse each published range once instead of once for each day of the grid.
export function monthGridDays(month,events,milestones=[]) {
    const days=monthDays(month).map(day=>({day,events:[],milestones:[]}));
    const byDate=new Map(days.filter(cell=>cell.day).map(cell=>[cell.day,cell]));
    for(const event of events){
        const {start,end}=eventDateDisplay(event);
        if(!start||start.slice(0,7)>month||(end||start).slice(0,7)<month)continue;
        for(const [date,cell] of byDate)if(start<=date&&date<=(end||start))cell.events.push(event);
    }
    for(const item of milestones)byDate.get(item.day)?.milestones.push(item);
    return days;
}

export function eventsInPeriod(events, month, day) {
    if (day) return events.filter(event => eventOccursOn(event, day));
    if (!month) return events;
    const from = `${month}-01`;
    const until = `${shiftMonth(month, 1)}-01`;
    return events.filter(event => {
        const { start, end, key, precision } = eventDateDisplay(event);
        if(precision==='month')return key===month;
        return start && start < until && (end || start) >= from;
    });
}

// Keep distinct multi-day ranges explicit rather than hiding their end date.
export function sameDateGroup(first, second) {
    if (!first || !second) return false;
    const a = eventDateDisplay(first), b = eventDateDisplay(second);
    return Boolean(a.start && a.start === b.start && a.end === b.end);
}

export function groupEventsByDate(events) {
    const dated = new Map();
    const unknown = [];
    for (const event of events) {
        const { start, end, precision, key:month } = eventDateDisplay(event);
        if(precision==='month') {
            const key=month+'-99';
            if(!dated.has(key))dated.set(key,[]);
            dated.get(key).push(event);continue;
        }
        if (!start) {
            unknown.push([event]);
            continue;
        }
        const key = `${start}/${end}`;
        if (!dated.has(key)) dated.set(key, []);
        dated.get(key).push(event);
    }
    // ISO dates put single-day events before longer ranges with the same start.
    return [...Array.from(dated.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([, group]) => group), ...unknown];
}
