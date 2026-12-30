import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

let sequence = 0;
async function loadRoute(path, dependencies) {
    const key = `scraperTrigger${sequence++}`;
    globalThis[key] = dependencies;
    const source = (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/^import .*;\r?$/gm, '');
    try {
        return await import('data:text/javascript;base64,' + Buffer.from(`const {${Object.keys(dependencies)}} = globalThis[${JSON.stringify(key)}];\n${source}`).toString('base64'));
    } finally { delete globalThis[key]; }
}

const req = (path, authorization) => new Request(`https://calendar.test${path}`, {
    headers: authorization ? { authorization } : {},
});

test('production has one weekly five-source sync and preserves the monthly organizer crawl',async()=>{
    const config=JSON.parse(await readFile(new URL('../vercel.json',import.meta.url),'utf8'));
    assert.deepEqual(config.crons.filter(item=>item.path.startsWith('/api/cron/scrape')),[]);
    const actions=await readFile(new URL('../.github/workflows/scraper.yml',import.meta.url),'utf8');
    assert.deepEqual([...actions.matchAll(/- cron: '([^']+)'/g)].map(x=>x[1]),['10 1 * * 3','10 1 * * 0-2,4-6','10 5 1 * *','37 * * * *','12 22,23 * * *']);
    const routing = "github.event.schedule == '10 5 1 * *' && 'organizers' || github.event.schedule == '10 1 * * 3' && 'weekly' || 'stopandgo'";
    assert.equal(actions.split(routing).length - 1, 2);
    const clock=actions.split('  clock:')[1].split('  scrape:')[0];
    assert.doesNotMatch(clock,/secrets\.|DATABASE_URL|npm ci/);
    assert.match(clock,/actions\/artifacts/);
    assert.match(actions,/RECOVERY_ONLY: .*needs.clock.outputs.due/);
    assert.ok(actions.includes("github.ref == 'refs/heads/master'"));
});

test('scheduled scrape endpoint requires CRON_SECRET and starts only daily or weekly minimal runs', async t => {
    const previous = process.env.CRON_SECRET;
    t.after(() => { if (previous === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = previous; });
    let calls = 0;
    const route = await loadRoute('../app/api/cron/scrape/route.js', {
        startCalendarSync: async options => { calls++; return { accepted: true, ...options }; },
    });

    delete process.env.CRON_SECRET;
    assert.equal((await route.GET(req('/api/cron/scrape'))).status, 503);
    process.env.CRON_SECRET = 'cron-test-secret';
    assert.equal((await route.GET(req('/api/cron/scrape', 'Bearer wrong'))).status, 401);
    assert.equal((await route.GET(req('/api/cron/scrape?scope=manual', 'Bearer cron-test-secret'))).status, 400);
    assert.equal(calls, 0);

    const response = await route.GET(req('/api/cron/scrape?scope=daily', 'Bearer cron-test-secret'));
    assert.equal(response.status, 202);
    assert.equal((await response.json()).scope, 'daily');
    assert.equal(calls, 1);
    const weekly=await route.GET(req('/api/cron/scrape','Bearer cron-test-secret'));
    assert.equal((await weekly.json()).scope,'weekly');
});

test('manual scrape endpoint requires an administrator and queues the minimal pipeline', async () => {
    let calls = 0;
    const denied = await loadRoute('../app/api/force-scrape/route.js', {
        startCalendarSync: async () => { calls++; },
        requireAdmin: async () => ({ authorized: false, status: 403, error: 'Denied' }),
    });
    assert.equal((await denied.POST(req('/api/force-scrape'))).status, 403);
    assert.equal(calls, 0);

    const allowed = await loadRoute('../app/api/force-scrape/route.js', {
        startCalendarSync: async options => { calls++; return { accepted: true, ...options }; },
        requireAdmin: async () => ({ authorized: true }),
    });
    const response = await allowed.POST(req('/api/force-scrape'));
    assert.equal(response.status, 202);
    assert.equal((await response.json()).scope, 'manual');
    assert.equal(calls, 1);
    const onlyStopGo=await allowed.POST(req('/api/force-scrape?scope=stopandgo'));
    const single=await onlyStopGo.json();assert.equal(onlyStopGo.status,202);assert.equal(single.scope,'stopandgo');assert.equal(single.triggeredBy,'ADMIN_STOPANDGO');
    assert.equal((await allowed.POST(req('/api/force-scrape?scope=unknown'))).status,400);assert.equal(calls,2);
});

test('Vercel cannot start manual or scheduled scraping',async t=>{
    const previous=process.env.VERCEL;
    process.env.VERCEL='1';
    t.after(()=>{if(previous===undefined)delete process.env.VERCEL;else process.env.VERCEL=previous;});
    for (const [path,method] of [['cron/scrape','GET'],['force-scrape','POST'],['admin/scraper-retry','POST'],['admin/organizers','POST']]){
        const route=await loadRoute('../app/api/'+path+'/route.js',{});
        assert.equal((await route[method](req('/api/'+path))).status,410);
    }
});
