import test from 'node:test';
import assert from 'node:assert/strict';
import {fixtureModule} from './fixtureModule.mjs';
import {seasonRows,weekPlan,seasonSummary,inMonth,monthSundays,gapDays} from '../app/utils/season.js';
import {sundayKey,cleanPlan,updateSeason} from '../app/utils/participationPlan.js';

const now='2027-05-17T10:00:00.000Z';
const race={id:'a',title:'Maratona',date:'22 a 23 MAI 2027'};
const second={id:'b',title:'Estrada',date:'23 MAI 2027'};
const later={id:'c',title:'Gravel',date:'6 JUN 2027',registrationClosesAt:'2027-05-20T23:59:00Z'};
const rows=(events,weekends=[])=>seasonRows(events,{weekends,planFor:r=>r.saved,statusFor:r=>r.saved?.status||'interested'});

test('seven days include today and day six, with one task per overlap and date changes at midnight',()=>{
    const all=rows([later,second,race]);
    const week=weekPlan(all,now);
    assert.equal(week.until,'2027-05-23');
    assert.equal(week.next.event.id,'a');
    assert.deepEqual(week.tasks.map(t=>[t.kind,t.day]),[['deadline','2027-05-20'],['clash','2027-05-23']]);
    assert.equal(weekPlan(all,'2027-05-16').tasks.length,1);
    assert.equal(weekPlan(all,'2027-05-23').next.event.id,'a');
    assert.equal(weekPlan(all,'2027-05-24').next.event.id,'c');
    assert.equal(gapDays('2027-05-23','2027-06-06'),14);
});
test('week includes a second distinct race and the last Saturday can be blocked from either month',()=>{
    const another={...second,date:'19 MAI 2027'};
    const week=weekPlan(rows([another,race]),now);
    assert.deepEqual(week.upcomingThisWeek.map(r=>r.event.id),['a']);
    assert.equal(monthSundays('2027-07').at(-1),'2027-08-01');
    assert.equal(monthSundays('2027-08')[0],'2027-08-01');
    const sat={...race,date:'31 JUL 2027'};
    assert.equal(rows([sat],['2027-08-01'])[0].blocked,'2027-08-01');
});
test('removing a race also clears private notes in memory before it is saved again',()=>{
    const state={states:[{eventId:'a',status:'going',plan:{notes:'Personal'}}]};
    const dismissed=updateSeason(state,{states:[{eventId:'a',status:'dismissed'}]});
    assert.deepEqual(updateSeason(dismissed,{states:[{eventId:'a',status:'going'}]}).states[0].plan,{});
});
test('partial dates and sort anchors do not create a race day or conflict',()=>{
    const all=rows([{...race,date:'— MAI 2027',sortDate:'2027-05-22T00:00:00Z'},{...second,date:'Por definir'}]);
    assert.equal(all[0].start,undefined);
    assert.equal(inMonth(all[0],'2027-05'),true);
    assert.equal(all[1].key,'unknown');
    assert.equal(weekPlan(all,now).next,undefined);
    assert.equal(weekPlan(all,now).tasks.length,0);
});
test('a race across years is visible in both months and billed only in the start year',()=>{
    const all=rows([{...race,date:'31 DEZ 2026 a 2 JAN 2027',saved:{role:'goal',plan:{paid:28.10,travelCost:0.20}}}]);
    for (const month of ['2026-12','2027-01']) assert.ok(inMonth(all[0],month));
    assert.deepEqual(seasonSummary(all,'2026'),{count:1,goals:1,withExpenses:1,cents:2830});
    assert.equal(seasonSummary(all,'2027').count,0);
});
test('alternatives and unavailable weekends do not compete for the next event',()=>{
    const all=rows([race,{...second,saved:{role:'backup'}},later],['2027-05-23']);
    const week=weekPlan(all,now);
    assert.equal(week.next.event.id,'c');
    assert.deepEqual(week.tasks.map(t=>t.kind),['deadline','blocked']);
    assert.deepEqual(monthSundays('2027-05'),['2027-05-02','2027-05-09','2027-05-16','2027-05-23','2027-05-30']);
    assert.ok(sundayKey('2027-05-23'));
    for(const bad of ['2027-05-22','2027-02-31','2027-01-03T00:00:00Z'])assert.equal(sundayKey(bad),false);
});
test('only confirmed, actionable closing dates cause reminders',()=>{
    for(const update of [{saved:{status:'registered'}},{registrationClosesAt:'2027-05-17T09:00:00Z'},{temporalEvidence:{registrationClose:{precision:'month'}}},{registrationClosesAt:'2027-05-24'},{registrationClosesAt:null}]){
        assert.deepEqual(weekPlan(rows([{...later,...update}]),now).tasks,[]);
    }
    const week=weekPlan(rows([{...race,title:'Maratona cancelada'}]),now);
    assert.equal(week.next,undefined);
    assert.equal(week.tasks[0].kind,'cancelled');
});
test('only explicit costs count, including free entry, without estimating prices',()=>{
    const all=rows([{...race,saved:{plan:{paid:0}}},{...second,price:30},later]);
    assert.deepEqual(seasonSummary(all,'2027'),{count:3,goals:0,withExpenses:1,cents:0});
    assert.deepEqual(cleanPlan({notes:'  casa  ',paid:0,route:' '}),{notes:'casa',paid:0});
    for(const invalid of [{paid:-1},{gain:2.1},{km:Infinity},{paid:'35'},{notes:'a'.repeat(1201)},{paid:1.234},{owner:'other'},null])assert.throws(()=>cleanPlan(invalid));
});
test('changing role or merging aliases preserves notes until explicitly cleared',()=>{
    const plan={km:75,notes:'Private'};
    const old={states:[{eventId:'older',plan,status:'going'}]};
    const row={eventId:'a',aliases:['older'],status:'going',role:'goal'};
    let state=updateSeason(old,{states:[row]});
    assert.equal(state.states.length,1);
    assert.deepEqual(state.states[0].plan,plan);
    state=updateSeason(state,{sunday:'2027-05-23',blocked:true});
    assert.deepEqual(state.weekends,['2027-05-23']);
    assert.deepEqual(updateSeason(state,{states:[{...row,plan:{}}]}).states[0].plan,{});
    assert.equal(updateSeason(state,{states:[{...row,status:''}]}).states.length,0);
});

const endpoint='https://calendar.test/api/planning/states';
const request=(body,origin='https://calendar.test')=>new Request(endpoint,{method:'PUT',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
async function apiFor(prisma,userId='account'){
    return fixtureModule('../app/api/planning/states/route.js',{
        '@/app/lib/sessionServer':{auth:async()=>({userId})},
        '@/app/lib/db':{prisma},
        '@/app/lib/requestBody':await import('../app/lib/requestBody.js'),
        '@/app/lib/getPublicCalendarEvents':{getPublicEvent:async id=>['a','b'].includes(id)?race:null}
    });
}
test('only the private season view selects private fields and weekends for its own account',async()=>{
    const selections=[];
    const api=await apiFor({eventParticipation:{findMany:async q=>{assert.equal(q.where.userId,'account');selections.push(q.select.plan);return [];}},
        seasonWeekend:{findMany:async q=>{assert.deepEqual(q.where,{userId:'account'});return [{sunday:'2027-05-23'}];}}});
    const result=await api.GET(new Request(endpoint));
    assert.deepEqual(await result.json(),{states:[]});
    const season=await api.GET(new Request(endpoint+'?season=1'));
    assert.equal(season.headers.get('cache-control'),'private, no-store');
    assert.deepEqual(await season.json(),{states:[],weekends:['2027-05-23']});
    assert.deepEqual(selections,[false,true]);
    assert.equal((await (await apiFor({},null)).GET(new Request(endpoint))).status,401);
});
test('account, origin, role, private data and weekend checks precede any database mutation',async()=>{
    const api=await apiFor({});
    const data={eventId:'a',status:'going'};
    for(const patch of [{account:'another'},{plan:{paid:-4}},{role:'unknown'},{sunday:'2027-05-22',blocked:true},{choices:[data,data]}]){
        assert.equal((await api.PUT(request({...data,...patch}))).status,400);
    }
    assert.equal((await api.PUT(request(data,'https://other.test'))).status,403);
    assert.equal((await api.PUT(request({...data,eventId:'unknown'}))).status,404);
});
test('both decisions commit together and changing a status keeps existing details private',async()=>{
    const changes=[];let transactions=0;
    const plan={paid:35,notes:'Private'};
    const tx={eventParticipation:{findFirst:async()=>({plan,role:'prep'}),upsert:async op=>changes.push(op.update)}};
    const api=await apiFor({$transaction:fn=>{transactions++;return fn(tx);}});
    const result=await api.PUT(request({choices:[{eventId:'a',status:'registered',role:'goal'},{eventId:'b',status:'going',role:'backup'}]}));
    assert.equal(result.status,200);
    assert.equal(transactions,1);
    assert.deepEqual(changes.map(r=>r.plan),[plan,plan]);
    assert.ok(!(await result.text()).includes('Private'));
    await api.PUT(request({eventId:'a',status:'dismissed'}));
    assert.deepEqual(changes[2],{role:'undecided',status:'dismissed',plan:{}});
});
