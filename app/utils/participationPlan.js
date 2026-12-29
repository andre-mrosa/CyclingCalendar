export const roles = ['undecided', 'goal', 'prep', 'backup'];
export const fields = {route: 100, lodging: 160, travel: 160, notes: 1200};
export const amounts = {km: 10000, gain: 150000, paid: 100000, lodgingCost: 100000, travelCost: 100000, riddenKm: 10000, carKm: 50000, consumption: 200, fuelPrice: 100, otherCost: 100000};
export const sundayKey = value => typeof value === 'string' && /^20\d\d-\d\d-\d\d$/.test(value) &&
    new Date(value).getUTCDay() === 0 && new Date(value).toISOString().slice(0,10) === value;

// Only private, user-entered facts. Missing numbers and zero are different.
export function cleanPlan(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Invalid plan');
    const out = {};
    for (const [k,v] of Object.entries(input)) {
        if (k==='reviewedOn') {
            if(typeof v!=='string'||!/^20\d\d-\d\d-\d\d$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)throw Error('Invalid date');
            out[k]=v;
        } else if (Object.hasOwn(fields,k)) {
            if (typeof v !== 'string' || v.length > fields[k] || v.includes('\0')) throw Error('Invalid text');
            if (v.trim()) out[k] = v.trim();
        } else if (Object.hasOwn(amounts,k)) {
            const scale=k==='fuelPrice'?1000:100;
            if (!Number.isFinite(v) || v < 0 || v > amounts[k] || (k==='gain' && !Number.isInteger(v)) ||
                Math.abs(v*scale-Math.round(v*scale)) > 1e-7) throw Error('Invalid number');
            out[k] = v;
        } else throw Error('Unknown field');
    }
    return out;
}

export function updateSeason(current, changes) {
    const weekends = new Set(current?.weekends || []);
    let states = current?.states || [];
    if (changes.sunday) {
        if (changes.blocked) weekends.add(changes.sunday);
        else weekends.delete(changes.sunday);
    }
    for (const row of changes.states || []) {
        const ids = new Set([row.eventId, ...(row.aliases || [])]);
        const old = states.find(s => ids.has(s.eventId));
        states = states.filter(s => !ids.has(s.eventId));
        if (row.status) states.unshift({eventId:row.eventId, status:row.status, role:row.role ?? old?.role ?? 'undecided', plan:row.status==='dismissed'?{}:row.plan ?? old?.plan ?? {}});
    }
    return {states, weekends:[...weekends].sort()};
}
