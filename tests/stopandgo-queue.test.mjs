import test from 'node:test';
import assert from 'node:assert/strict';
import { stopAndGoHistory } from '../app/lib/scrapers/stopandgoPlan.js';
import { fixtureModule } from './fixtureModule.mjs';
import { qualityIssues } from '../app/lib/sourceQuality.js';

const start = Date.UTC(2026,11,19);
const day = 86400000;
const years = ['2026','2027'];
const urls = Array.from({length:445},(_,i) => 'https://stopandgo.net/events/prova-2027-' + i);
const listed = new Set(urls.slice(0,19));
test('shrinking batches report failed pages without false volume or discovery alarms', () => {
    const current={processed:1,coverage:{backlog:true,discovered:10,failed:1,unresolved:0}};
    const previous={processed:19,coverage:{discovered:445}};
    assert.deepEqual(qualityIssues(current,previous).map(issue=>issue.code),['unreadCandidates']);
});
function database() {
    let row;
    return {systemLog:{findUnique:()=>row, upsert:({create})=>{row=create;}}};
}

test('355 candidates drain across six days, including Wednesday, without rereading the original 90', async () => {
    const db = database();
    const old = await stopAndGoHistory(db,years,start-day);
    await old.save(urls.slice(0,90).map((url,i)=>[url,i<19?'saved':i<39?'past':'outsideYears']));
    const seen = new Set();
    for (let i=0; i<6; i++) {
        const mode = i === 4 ? 'refresh' : 'resume';
        const queue = await stopAndGoHistory(db,years,start+i*day);
        const resumed = queue.resume(mode);
        assert.equal(resumed === null, i===0 || i===4);
        const plan = resumed || queue.plan(urls,listed,undefined,mode);
        if (!i) assert.equal(plan.cached.length,90);
        await queue.reserve(plan);
        assert.ok(plan.urls.length <= 60);
        assert.deepEqual((await stopAndGoHistory(db,years,start+i*day)).resume('resume').urls,[]);
        for (const url of plan.urls) {
            if (seen.size < 355) {
                assert.ok(!urls.slice(0,90).includes(url));
                assert.ok(!seen.has(url));
                seen.add(url);
            }
        }
        await queue.save(plan.urls.map(url=>[url,'nonCycling']));
    }
    assert.equal(seen.size,355);
});

test('interruption, failures, cancellation and season changes retain the daily budget', async () => {
    const db=database();
    const queue=await stopAndGoHistory(db,years,start);
    const plan=queue.plan(urls,listed,undefined,'refresh');
    await queue.reserve(plan);
    await queue.save(plan.urls.map((url,i)=>[url,i<5?'saved':i===5?'failed':null]));
    const second=await stopAndGoHistory(db,years,start+1);
    const resume=second.resume('resume');
    assert.equal(resume.urls.length,54);
    assert.equal(resume.urls[0],plan.urls[6]);
    assert.equal(resume.deferred.at(-1),plan.urls[5]);
    await second.reserve(resume);
    assert.deepEqual((await stopAndGoHistory(db,years,start+2)).resume('refresh').urls,[]);
    assert.equal((await stopAndGoHistory(db,years,start+day)).resume('resume').urls[0],resume.urls[0]);
    assert.equal((await stopAndGoHistory(db,['2027','2028'],start+day)).resume('resume'),null);
});

test('the GitHub batch reads only pending URLs and stops making requests when the queue is empty', async () => {
    const db=database();
    const history=await stopAndGoHistory(db,years,Date.now()-day);
    const plan=history.plan(urls.slice(0,3),listed,undefined,'refresh');
    await history.reserve(plan);
    await history.save([[urls[0],'saved']]);
    const requests=[];
    const scraper=await fixtureModule('../app/lib/scrapers/stopandgo.js',{
        '../db.js':{prisma:db},
        '../logger.js':{logInfo:async()=>{},logError:async(_s,m)=>assert.fail(m)},
        './stopandgoAccess.js':{createStopAndGoAccess:({interval})=>{
            assert.equal(interval,3000);
            return async url=>{requests.push(url);return new Response('<div><h1>Corrida</h1><div>Lisboa</div><div>Atletismo</div></div>');};
        }},
    });
    for(let i=0;i<2;i++) await scraper.scrapeStopAndGo({years,batchMode:'resume'});
    assert.deepEqual(requests,urls.slice(1,3));
    assert.deepEqual(JSON.parse(db.systemLog.findUnique().details).pending,[]);
});

test('HTTP 403 stops the batch immediately and preserves the remaining addresses', async () => {
    const db=database();
    const history=await stopAndGoHistory(db,years,Date.now()-day);
    await history.reserve(history.plan(urls.slice(0,5),listed,undefined,'refresh'));
    const requests=[];
    const scraper=await fixtureModule('../app/lib/scrapers/stopandgo.js',{
        '../db.js':{prisma:db},
        '../logger.js':{logInfo:async()=>{},logError:async()=>{}},
        './stopandgoAccess.js':{createStopAndGoAccess:()=>async url=>{
            requests.push(url);
            throw Object.assign(Error('HTTP 403'),{code:'SOURCE_ACCESS_DENIED',status:403,retryable:false});
        }},
    });
    await assert.rejects(scraper.scrapeStopAndGo({years,batchMode:'resume'}),{status:403});
    assert.deepEqual(requests,[urls[0]]);
    const saved=JSON.parse(db.systemLog.findUnique().details);
    assert.equal(saved.used,1);
    assert.deepEqual(saved.pending,[...urls.slice(1,5),urls[0]]);
});
