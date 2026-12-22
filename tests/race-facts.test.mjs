import test from 'node:test';
import assert from 'node:assert/strict';
import {activeFacts,projectRaceFacts,raceNumbers} from '../app/utils/raceFacts.js';
import {normalizeSearch,savedSearchMatches} from '../app/utils/savedSearches.js';
import {filterEvents} from '../app/utils/filterEvents.js';
import {toPublicEvent} from '../app/lib/publicEvent.js';
import {mergeEvents} from '../app/utils/mergeEvents.js';
import {approvedSource,parseSource,collectRaceFacts} from '../maintenance/race-sources.mjs';
import {publishReviewedRoutes} from '../maintenance/reviewed-routes.mjs';
import {normalizeSubmission,reviewSubmission} from '../app/lib/organizerSubmissions.js';

const day='2027-05-15',today='2027-01-03',now=new Date(today);
const url='https://organizer.pt/entry';
const numbers={routes:[{km:75,gainM:1800},{km:125,gainM:1000}],fees:[
    {from:'2026-12-01',until:'2027-03-31',cents:3500},{from:'2027-04-01',until:'2027-05-07',cents:4200}]};
const facts={...numbers,origin:'organizer',version:1,sourceUrl:url,day,validThrough:day,checkedAt:now.toISOString()};
const event={id:'race',source:'Organizador',title:'Corrida',link:url,date:'15 MAI 2027',sortDate:day,raceFacts:facts};
const grant={url,until:day,day,eventId:event.id,parser:'feed',basis:'written',evidence:'approval-01',robotsReviewed:true,fields:['km','gainM','fees']};
test('typed projection drops free text, invalid dates, impossible ranges and unapproved details',()=>{
    for(const input of [{},{routes:[{km:0}]},{routes:[{km:22,gainM:-1}]},{fees:[{from:'2027-02-29',until:day,cents:1}]},
        {fees:[numbers.fees[0],numbers.fees[0]]},{fees:[{from:today,until:day,cents:1.9}]},{routes:[{km:10},{km:10}]}])
        assert.equal(raceNumbers(input,day),null);
    const unsafe={...facts,text:'private',routes:[{km:91,gpx:'private'}]};
    assert.ok(!JSON.stringify(toPublicEvent({...event,raceFacts:unsafe})).includes('private'));
    assert.equal(toPublicEvent({...event,title:'Race Cancelada'}).raceFacts,undefined);
    assert.equal(toPublicEvent({...event,raceFacts:{...facts,day:today}}).raceFacts,undefined);
    assert.equal(toPublicEvent({...event,raceFacts:{...facts,sourceUrl:'javascript:123'}}).raceFacts,undefined);
    assert.deepEqual(toPublicEvent(toPublicEvent(event)).raceFacts,facts);
});
test('date-bound phases, expiry, no invented price, no mixing different routes',()=>{
    assert.equal(activeFacts(event,'2027-03-31').fee.cents,3500);
    assert.equal(activeFacts(event,'2027-04-01').fee.cents,4200);
    assert.ok(!activeFacts(event,'2027-05-08').fee);
    assert.ok(!activeFacts({...event,registrationClosesAt:'2027-05-07T18:00:00Z'},'2027-05-07').fee);
    assert.equal(activeFacts({...event,raceFacts:{...facts,origin:'feed'}},'2027-01-15'),null);
    assert.equal(activeFacts(event,'2027-05-16'),null);
    const filters={maxKm:80,maxGain:1200,maxEuro:35};
    assert.deepEqual(filterEvents([event],{...filters,today}),[]);
    assert.deepEqual(filterEvents([event],{...filters,today,maxGain:1800}),[event]);
    assert.deepEqual(filterEvents([event],{...filters,today:'2027-04-01',maxGain:1800}),[]);
    assert.deepEqual(filterEvents([{...event,raceFacts:null}],{maxEuro:0,today}),[]);
    assert.equal(normalizeSearch({...filters,maxEuro:0}).maxEuro,0);
    assert.equal(savedSearchMatches(filters,{...filters,maxKm:81}),false);
});
test('reviewed values survive a merge without overwriting the organizer',()=>{
    const same={...event,id:'two',raceFacts:{...facts,origin:'feed',checkedAt:'2027-01-04T00:00:00Z'}};
    assert.equal(mergeEvents([same,event])[0].raceFacts.origin,'organizer');
    assert.equal(projectRaceFacts(facts,day,null),null);
});
test('no permission, expiry, robots review missing or invalid field means no request',async()=>{
    for(const patch of [{basis:'public'},{evidence:''},{robotsReviewed:false},{until:'2027-01-02'},{fields:['text']},{url:'http://organizer.pt/entry'}])
        assert.equal(approvedSource({...grant,...patch},today),false);
    assert.equal((await collectRaceFacts({},[{...grant,basis:'public'}],{now})).requested,0);
});
test('an approved feed cannot change edition, mix currencies, copy raw values or overwrite a concurrent edit',async()=>{
    const feed={...numbers,eventId:'race',version:1,unit:'individual',currency:'EUR',day,extra:'private'};
    for(const patch of [{eventId:'other'},{day:today},{currency:'USD'},{unit:'team'}])
        assert.equal(parseSource(grant,JSON.stringify({...feed,...patch})),null);
    let writes=0;
    const db={event:{findUnique:async()=>({...event,updatedAt:now,raceFacts:null}),updateMany:async ({where,data})=>{
        assert.equal(where.updatedAt,now);assert.deepEqual(data.raceFacts,{...facts,origin:'feed'});writes++;return {count:0};
    }}};
    const read=async (target,options)=>{
        assert.equal(target,url);assert.equal(options.redirects,0);
        return {contentType:'application/json',buffer:Buffer.from(JSON.stringify(feed))};
    };
    assert.equal((await collectRaceFacts(db,[grant],{now,read})).updated,0);
    assert.equal(writes,1);
    assert.equal((await collectRaceFacts(db,[grant,grant],{now,warn:()=>{},read:async()=>{throw Error('refused');}})).requested,1);
    assert.equal(writes,1);
});
test('MQ only parses the main course of the correct edition, never optional challenges',()=>{
    const html='<span class="hub-date">15 de maio de 2027 · Amarante</span><div class="hub-stats-strip"><div class="hub-stat-item">187 Km</div><div class="hub-stat-item">6.230 M D+</div></div><div>+70km</div>';
    assert.deepEqual(parseSource({...grant,parser:'mq'},html).routes,[{km:187,gainM:6230}]);
    assert.equal(parseSource({...grant,parser:'mq',day:today},html),null);
});
test('Bairrada excludes team, kit and stale tariffs and interprets two distinct phases',()=>{
    const html='<h1>Bairrada Ultra Marathon</h1><h2>ÁGUEDA, 15 DE MAIO DE 2027</h2><p>Regulamento Oficial – Bairrada Ultra Marathon 2027</p><p>Data: 15 de maio de 2027</p><p>Período de inscrições De 1 de dezembro de 2026 (00h00) a 7 de maio de 2027 (23h59).</p><div class="registration-side"><div class="reg-number">145KM</div></div><div class="rules"><p>1.ª Fase — até 31 de março de 2027 (23h59)</p><ul><li>Individual: 35,00 €</li><li>Duplas: 55,00 €</li></ul><p>2.ª Fase — de 1 de abril a 7 de maio de 2027 (23h59)</p><ul><li>Individual: 42,00 €</li></ul></div> Jersey 12€';
    const row={...grant,parser:'bairrada'};
    assert.deepEqual(parseSource(row,html),{routes:[{km:145}],fees:numbers.fees});
    assert.equal(parseSource(row,html.replace('Marathon 2027','Marathon 2026')),null);
});
test('declaration, authorization and manual review are required for an organizer',async()=>{
    const form={organizerName:'Clube',sourceUrl:url,place:'Porto',title:'Corrida',start:day,modality:'BTT',categories:[],facts:numbers,declaration:true};
    assert.throws(()=>normalizeSubmission(form));
    const submission=normalizeSubmission({...form,authorizeFacts:true});
    let saved;
    const tx={organizerSubmission:{findUnique:async()=>({...submission,status:'PENDING',id:'s'}),updateMany:async()=>({count:1}),update:async()=>{}},event:{create:async({data})=>(saved=data)}};
    const db={$transaction:cb=>cb(tx)};
    await assert.rejects(reviewSubmission(db,{id:'s',action:'approve',note:''}));
    await reviewSubmission(db,{id:'s',action:'approve',note:'',confirmed:true});
    assert.deepEqual(saved.raceFacts.fees,numbers.fees);
    assert.equal(saved.raceFacts.origin,'organizer');
});
test('a one-off check cannot overwrite, roll dates or reverify an edition',async()=>{
    let row={...event,date:'14 MAR 2027',sortDate:'2027-03-14',raceFacts:null};
    const db={event:{findUnique:async()=>row,updateMany:async({data})=>{row.raceFacts=data.raceFacts;return {count:1};}}};
    assert.equal(await publishReviewedRoutes(db,now),1);
    assert.equal(await publishReviewedRoutes(db,now),0);
    assert.deepEqual(row.raceFacts.fees,[]);
});
