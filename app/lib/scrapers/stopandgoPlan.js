// Only store canonical URLs, outcomes and timestamps. The shared scraper lease
// serializes updates. A cancelled job can lose at most the current block.
const id = 'operational-stopandgo-history';
const DAY = 86400000;
export const DAILY_PAGES = 60;
const canonical = url => typeof url === 'string' && /^https:\/\/stopandgo\.net\/events\/[\w-]+$/.test(url);
const ttl = { past: 42, outsideYears: 28, nonCycling: 42, unavailable: 14 };
const bike = /btt|gravel|downhill|cycling|bike|granfondo|grandfondo|racenature|xcm|xco|dhi|dhu|ciclocross|ciclismo/i;

export async function stopAndGoHistory(db, years, now = Date.now()) {
    const row = await db?.systemLog?.findUnique?.({ where: { id }, select: { details: true } });
    const data = row?.details && JSON.parse(row.details);
    const season = years.join(',');
    const history = new Map(data?.season === season ? data.entries.filter(([, , time]) =>
        Number.isFinite(time) && time <= now && now - time < 90 * DAY).map(([url, reason, time]) =>
        [url, { reason, time }]) : []);
    const today = new Date(now).toISOString().slice(0,10);
    let pending = data?.season === season && Array.isArray(data.pending)
        ? [...new Set(data.pending.filter(canonical))] : null;
    let refreshed = pending ? data.refreshed : null;
    let used = data?.day === today ? data.used || 0 : 0;
    let reserved = 0;
    return {
        // Only a weekly run (or a missing/stale queue) needs discovery. A
        // completed queue is distinct from a queue that was never initialized.
        resume(mode, recovering = false) {
            if (!mode) return null;
            if (used >= DAILY_PAGES) return { urls:[], deferred:pending || [], cached:[] };
            if (recovering || mode === 'refresh' || !pending || !refreshed || now - refreshed >= 8 * DAY) return null;
            return { urls:pending.slice(0, DAILY_PAGES-used), deferred:pending.slice(DAILY_PAGES-used), cached:[] };
        },
        plan(urls, listed, limit = 90, mode) {
            if (mode) limit = Math.max(0, DAILY_PAGES - used);
            const cached = [], priority = [], cycling = [], other = [];
            for (const url of new Set(urls)) {
                const previous = history.get(url);
                if (mode === 'resume' && previous && previous.reason !== 'failed' && now - previous.time < 6 * DAY)
                    cached.push([url, previous.reason]);
                else if (listed.has(url)) priority.push(url);
                else if (previous && now - previous.time < (ttl[previous.reason] || 0) * DAY)
                    cached.push([url, previous.reason]);
                else if (previous?.reason === 'saved' || bike.test(url)) cycling.push(url);
                else other.push(url);
            }
            const oldest = (a,b) => (history.get(a)?.time || 0) - (history.get(b)?.time || 0);
            // Reserve a small rotating sample for neutral sitemap URLs. A title
            // alone cannot establish that a page is or is not a cycling event.
            const reserve = Math.min(12, other.length, Math.max(0, limit - priority.length));
            const ordered = [...priority.sort(oldest), ...cycling.sort(oldest)];
            const split = Math.max(priority.length, limit - reserve);
            let queue = [...ordered.slice(0, split), ...other.sort(oldest), ...ordered.slice(split)];
            if (mode) {
                // Retain unfinished pages across weekly refreshes. Give new
                // listings priority, then drain the older backlog in order.
                const excluded = new Set(cached.map(([url]) => url));
                const fresh = priority.filter(url => !history.has(url));
                queue = [...new Set([...fresh, ...(pending || []).filter(url => !excluded.has(url)), ...queue])];
                refreshed = now;
            }
            return { cached, urls: queue.slice(0,limit), deferred: queue.slice(limit) };
        },
        async reserve(plan) {
            if (!db?.systemLog?.upsert) throw Error('Stop and Go: fila persistente indisponível');
            pending = [...plan.urls, ...plan.deferred];
            if (!pending.every(canonical)) throw Error('Stop and Go: endereço inválido na fila');
            reserved = plan.urls.length;
            used += reserved;
            // Claim before reading. Cancellation cannot double today's budget.
            await this.save([]);
        },
        async save(outcomes) {
            if (!db?.systemLog?.upsert) return;
            const settled = new Set(), failed = new Set();
            for (const [url, reason] of outcomes) {
                if (!reason || reason === 'deferred') continue;
                history.set(url, { reason, time: now });
                if (reason === 'failed') failed.add(url);
                else settled.add(url);
            }
            if (pending && outcomes.length) {
                const retry = pending.filter(url => failed.has(url));
                pending = [...pending.filter(url => !settled.has(url) && !failed.has(url)), ...retry];
                // Only return unused slots after an interrupted block, never
                // after a continuation that already reserved its own pages.
                if (reserved && outcomes.length === reserved) used -= reserved - settled.size - failed.size;
            }
            const entries = [...history].sort((a,b) => b[1].time-a[1].time).slice(0,2500)
                .map(([url, value]) => [url, value.reason, value.time]);
            const record = { level:'INFO', source:'SYSTEM', message:'Histórico de leitura Stop and Go',
                details: JSON.stringify({ season, entries, pending, refreshed, day:today, used }), createdAt: new Date(now) };
            await db.systemLog.upsert({ where:{id}, create:{id,...record}, update:record });
        },
    };
}
