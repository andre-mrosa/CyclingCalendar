import test from 'node:test';
import assert from 'node:assert/strict';
import {weekPlan,reviewDue,seasonSummary,eventCents,fuelCents,riddenTotal,seasonRows} from '../app/utils/season.js';
import {cleanPlan} from '../app/utils/participationPlan.js';
import {ridePushDue,processRidePush,pushWindow,processFavoritePush} from '../app/lib/favoritePush.js';
import {activatePushDevice} from '../app/utils/pushOnboarding.js';

const day='2027-05-23';
const now=new Date('2027-05-23T19:00:00Z');
const race={id:'a',title:'Prova',date:'22 a 23 MAI 2027',_allIds:['a','alias']};
const entry={status:'registered',eventId:'alias',role:'goal',plan:{notes:'Never push this',paid:12}};
function row(saved=entry,weekends=[]){
    return seasonRows([race],{weekends,statusFor:()=>saved.status,planFor:()=>saved})[0];
}
test('only explicit participation gets a review on the last day at 20 Lisbon, retained in-app for six more days',()=>{
    for(const stamp of ['2027-05-22T21:00','2027-05-23T19:59','2027-05-30T00:00'])assert.equal(reviewDue(row(),stamp),false);
    assert.ok(reviewDue(row(),day+'T20:00'));
    assert.equal(weekPlan([row()],day+'T20:00').next,undefined);
    assert.ok(weekPlan([row()],day+'T19:59').next);
    assert.ok(reviewDue(row({...entry,status:'going'}),'2027-05-29T23:59'));
    assert.equal(reviewDue(row(), '2027-05-24T00:00',0),false);
    for(const patch of [{status:'interested'},{status:'dismissed'},{role:'backup'},{plan:{riddenKm:0}},{plan:{reviewedOn:day}}]){
        assert.equal(reviewDue(row({...entry,...patch}),day+'T20:00'),false);
    }
    assert.equal(reviewDue(row(entry,[day]),day+'T20:00'),false);
    assert.equal(reviewDue({...row(),cancelled:true},day+'T20:00'),false);
});
test('monthly and annual costs separately track entered ride distance, not course length or car distance',()=>{
    const plan=cleanPlan({carKm:200,consumption:6.5,fuelPrice:1.739,paid:35,lodgingCost:48,otherCost:4,km:120,riddenKm:108.25});
    assert.equal(fuelCents(plan),2261);
    assert.equal(eventCents(plan),10961);
    assert.equal(eventCents({...plan,travelCost:0}),8700);
    assert.equal(eventCents({...plan,travelCost:30}),11700);
    assert.equal(eventCents({carKm:200,fuelPrice:1.739}),null);
    const rows=[{key:'2027-05',plan},{key:'2027-06',plan:{km:70,paid:12.50}},{key:'2028-05',plan:{riddenKm:99}}];
    assert.equal(seasonSummary(rows,'2027-05').cents,10961);
    assert.equal(seasonSummary(rows,'2027').cents,12211);
    assert.equal(riddenTotal(rows,'2027'),108.25);
    assert.equal(riddenTotal(rows,'2027-06'),null);
    for(const invalid of [{fuelPrice:-1},{carKm:-1},{fuelPrice:1.1234},{consumption:201},{reviewedOn:'2027-02-29'},{riddenKm:0.001}])assert.throws(()=>cleanPlan(invalid));
});
function fixture(){
    const sub={id:'sub',userId:'user',enabled:true,endpoint:'mock',language:'pt',hour:10,timeZone:'Europe/Lisbon',state:{postRide:true,lastRideDay:'',seenKeys:[]}};
    const messages=[];
    const db={
        favoritePushSubscription:{
            updateMany:async({data})=>{if(data.leaseUntil&&sub.leaseUntil)return {count:0};Object.assign(sub,data);return {count:1};},
            update:async({data})=>Object.assign(sub,data),findUnique:async()=>({...sub})
        },
        eventParticipation:{findMany:async({where})=>{assert.equal(where.userId,'user');assert.ok(where.eventId.in.includes('alias'));return [entry];}},
        seasonWeekend:{findMany:async()=>[]},favoriteEditionPreference:{findUnique:async()=>({follow:false})}
    };
    return {options:{now,row:sub,db,events:[race],send:async(_,m)=>messages.push(m)},messages};
}
test('the device must opt in and the local schedule works alongside edition notifications',async()=>{
    const {options,messages}=fixture();
    const before=new Date(now-1);
    assert.equal(ridePushDue(options.row,before),false);
    assert.equal(ridePushDue({...options.row,state:{}},now),false);
    assert.equal(pushWindow([{timeZone:'Europe/Lisbon'}],now).where.OR.length,2);
    const results=await Promise.all([processRidePush(options),processRidePush(options)]);
    assert.equal(messages.length,1);
    assert.ok(results.includes('sent')&&results.includes('busy'));
    assert.equal(messages[0].url,'/favoritos?plan=week');
    assert.doesNotMatch(JSON.stringify(messages[0]),/Never push|Prova|12|alias/);
    assert.equal(await processRidePush(options),'waiting');
    assert.equal(options.row.lastDeliveryDay,undefined);
    await processFavoritePush({...options,users:{getUser:async()=>({})}});
    assert.equal(options.row.state.lastRideDay,day);
    assert.equal(options.row.state.postRide,true);
    assert.equal(options.row.lastDeliveryDay,day);
});
test('review does not overwrite the digest or mark failed devices delivered',async()=>{
    const {options}=fixture();
    await assert.rejects(processRidePush({...options,send:async()=>{throw new Error('offline');}}));
    assert.equal(options.row.leaseUntil,null);
    assert.equal(options.row.state.lastRideDay,'');
    assert.equal(await processRidePush(options),'sent');
    const f=fixture();f.options.db.eventParticipation.findMany=async()=>[{...entry,plan:{reviewedOn:day}}];
    assert.equal(await processRidePush(f.options),'unchanged');
    assert.equal(f.messages.length,0);
});
test('enabling just evening reminders never turns on following, email or edition alerts',async()=>{
    const calls=[];
    const result=await activatePushDevice({subscription:{toJSON:()=>({})},postRide:true,follow:false,fetcher:async(url,request)=>{
        calls.push(url);assert.equal(JSON.parse(request.body).postRide,true);return Response.json({enabled:true,postRide:true});
    }});
    assert.deepEqual(calls,['/api/notifications/push']);
    assert.equal(result.follow,false);
});
