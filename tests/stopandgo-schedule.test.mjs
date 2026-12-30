import test from 'node:test';
import assert from 'node:assert/strict';
import {stopAndGoSchedule} from '../app/lib/scrapers/stopandgoSchedule.js';
import {stopAndGoHistory} from '../app/lib/scrapers/stopandgoPlan.js';
import {STOPANDGO_ACCESS_ID} from '../app/lib/scrapers/stopandgoAccess.js';

const until=Date.parse('2026-12-30T15:27:00Z');
const pending='https://stopandgo.net/events/raid';
function fixture(status, used=0, queue=[]) {
    const gate={status,retryAt:status===200?null:new Date(until).toISOString()};
    const history={season:'2026,2027',refreshed:until-86400000,day:'2026-12-30',used,entries:[],pending:queue};
    return {systemLog:{findUnique:async({where})=>({details:JSON.stringify(where.id===STOPANDGO_ACCESS_ID?gate:history)})}};
}
for (const status of [401,403,429]) test('same day restart after HTTP '+status+' with a previously empty queue',async()=>{
    const db=fixture(status);
    for(const clock of [true,false]) {
        const before=await stopAndGoSchedule(db,clock,until-1);
        assert.equal(before.skip,true);
        assert.equal(before.wake,until);
        assert.equal((await stopAndGoSchedule(db,clock,until)).skip,false);
    }
    const queue=await stopAndGoHistory(db,['2026','2027'],until);
    assert.equal(queue.resume('resume',true),null);
});
test('a late timer respects a renewed denial, a completed job and the daily budget',async()=>{
    assert.equal((await stopAndGoSchedule(fixture(403),true,until-60000)).skip,true);
    assert.equal((await stopAndGoSchedule(fixture(200),true,until)).wake,0);
    assert.equal((await stopAndGoSchedule(fixture(200),true,until)).skip,true);
    assert.equal((await stopAndGoSchedule(fixture(200),false,until)).skip,true);
    assert.equal((await stopAndGoSchedule(fixture(200,0,[pending]),false,until)).skip,false);
    const spent=fixture(429,60,[pending]);
    const tomorrow=Date.parse('2026-12-31T00:00:00Z');
    assert.equal((await stopAndGoSchedule(spent,true,until)).wake,tomorrow);
    assert.equal((await stopAndGoSchedule(spent,true,tomorrow)).skip,false);
});
test('rediscovery retains unfinished pages, with no second daily allowance',async()=>{
    const queue=await stopAndGoHistory(fixture(403,59,[pending]),['2026','2027'],until);
    const plan=queue.plan(['https://stopandgo.net/events/btt'],new Set(),undefined,'resume');
    assert.equal(plan.urls.length,1);
    assert.ok([...plan.urls,...plan.deferred].includes(pending));
});
