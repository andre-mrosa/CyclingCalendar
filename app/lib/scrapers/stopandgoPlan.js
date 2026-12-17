// Only store canonical URLs, outcomes and timestamps. The shared scraper lease
// serializes updates. A cancelled job can lose at most the current block.
const id = 'operational-stopandgo-history';
const DAY = 86400000;
const ttl = { past: 42, outsideYears: 28, nonCycling: 42, unavailable: 14 };
const bike = /btt|gravel|downhill|cycling|bike|granfondo|grandfondo|racenature|xcm|xco|dhi|dhu|ciclocross|ciclismo/i;

export async function stopAndGoHistory(db, years, now = Date.now()) {
    const row = await db?.systemLog?.findUnique?.({ where: { id }, select: { details: true } });
    const data = row?.details && JSON.parse(row.details);
    const season = years.join(',');
    const history = new Map(data?.season === season ? data.entries.filter(([, , time]) =>
        Number.isFinite(time) && time <= now && now - time < 90 * DAY).map(([url, reason, time]) =>
        [url, { reason, time }]) : []);
    return {
        plan(urls, listed, limit = 90) {
            const cached = [], priority = [], cycling = [], other = [];
            for (const url of urls) {
                const previous = history.get(url);
                if (listed.has(url)) priority.push(url);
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
            const queue = [...ordered.slice(0, split), ...other.sort(oldest), ...ordered.slice(split)];
            return { cached, urls: queue.slice(0,limit), deferred: queue.slice(limit) };
        },
        async save(outcomes) {
            if (!db?.systemLog?.upsert) return;
            for (const [url, reason] of outcomes) {
                if (reason && reason !== 'deferred') history.set(url, { reason, time: now });
            }
            const entries = [...history].sort((a,b) => b[1].time-a[1].time).slice(0,2500)
                .map(([url, value]) => [url, value.reason, value.time]);
            const record = { level:'INFO', source:'SYSTEM', message:'Histórico de leitura Stop and Go',
                details: JSON.stringify({ season, entries }), createdAt: new Date(now) };
            await db.systemLog.upsert({ where:{id}, create:{id,...record}, update:record });
        },
    };
}
