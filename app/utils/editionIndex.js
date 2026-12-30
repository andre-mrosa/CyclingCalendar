import { mergeEvents } from './mergeEvents.js';

// Only store the differences from the raw public rows. Their order and the
// index travel together in a single, revisioned snapshot.
export function buildEditionIndex(events, editions) {
    const raw = new Map(events.map(row => [row.id, row]));
    const merged = [], tags = [];
    for (const edition of editions) {
        const row = raw.get(edition.id);
        if (edition._allIds.length > 1 || row.date !== edition.date || row.sortDate !== edition.sortDate) {
            merged.push(edition);
        } else if (row.tag !== edition.tag) tags.push([row.id, edition.tag]);
    }
    return {version:1, count:events.length, merged, tags};
}

// A source or season selection can split a group. Never show information
// contributed by filtered-out sources in that case.
export function restoreEditions(rows, index) {
    if (index?.version !== 1 || !Array.isArray(index.merged) || !Array.isArray(index.tags)) return null;
    const ids = new Set(rows.map(row => row.id));
    const groups = new Map();
    for (const edition of index.merged) {
        const aliases = edition?._allIds;
        if (!Array.isArray(aliases) || !aliases.includes(edition.id)) return null;
        if (!aliases.some(id => ids.has(id))) continue;
        if (!aliases.every(id => ids.has(id))) return null;
        for (const id of aliases) groups.set(id, edition);
    }
    const tags = new Map(index.tags);
    const result = [];
    for (const row of rows) {
        const group = groups.get(row.id);
        if (group) {
            if (group._allIds[0] === row.id) result.push(group);
        } else result.push({...row, tag:tags.get(row.id) ?? row.tag, _allIds:[row.id]});
    }
    return result;
}

const prepared = new WeakMap();
export function rememberEditions(rows, index) {
    try {
        const restored = restoreEditions(rows, index);
        if (restored) prepared.set(rows, restored);
    } catch { /* Corrupt local index. Use the normal matcher. */ }
}

export function calendarEditions(rows, project) {
    if (!prepared.has(rows)) prepared.set(rows, mergeEvents(rows.map(project).filter(Boolean)));
    return prepared.get(rows);
}
