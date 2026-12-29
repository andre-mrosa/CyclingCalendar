import test from 'node:test';
import assert from 'node:assert/strict';
import webpush from 'web-push';
import { stopAndGoHistory } from '../app/lib/scrapers/stopandgoPlan.js';
import { pushWindow } from '../app/lib/favoritePush.js';
import { validateAlertJob, processBatches } from '../maintenance/run-alerts.mjs';
import { publishCatalogue, readCatalogue, catalogueList } from '../app/lib/publicCatalogue.js';
import { saveOfflineCatalogue } from '../app/utils/offlineSnapshot.js';

test('Stop and Go limits discovery, rotates neutral URLs and expires exclusions without suppressing listings',async()=>{
    let row;
    const db = {systemLog:{upsert:({create})=>{row=create;},findUnique:()=>row}};
    const start = Date.UTC(2026,11,17);
    const urls = Array.from({length:400},(_,i)=>'https://stopandgo.net/events/'+(i<100?'btt-':'')+i);
    const listed = new Set([urls.at(-1)]);
    const history = await stopAndGoHistory(db,['2027'],start);
    const first = history.plan(urls,listed);
    assert.equal(first.urls.length,90);
    assert.equal(first.urls[0],urls.at(-1));
    assert.equal(first.deferred.length,310);
    assert.equal(first.urls.filter(url=>!url.includes('btt')).length,13);
    await history.save(first.urls.map((url,i)=>[url,i===1?'failed':'past']));
    const second = (await stopAndGoHistory(db,['2027'],start+1000)).plan(urls,listed);
    assert.equal(second.cached.length,88);
    assert.equal(second.urls[0],urls.at(-1));
    assert.ok(second.urls.includes(first.urls[1])); // failed pages are eligible again
    assert.ok(second.urls.slice(1).filter(url=>url!==first.urls[1]).every(url=>!first.urls.includes(url)));
    assert.equal((await stopAndGoHistory(db,['2028'],start+1000)).plan(urls,listed).cached.length,0);
    assert.equal((await stopAndGoHistory(db,['2027'],start+43*86400000)).plan(urls,listed).cached.length,0);
});

test('push scheduler targets enabled devices on their local day and the next local hour',()=>{
    const now = new Date('2026-12-17T23:12:34Z');
    const {where,nextAt} = pushWindow([{timeZone:'Europe/Lisbon'},{timeZone:'Asia/Kathmandu'}],now);
    assert.equal(where.enabled,true);
    assert.equal(where.OR[0].hour.lte,23);
    assert.equal(where.OR[1].hour.lte,4);
    assert.deepEqual(where.OR[1].OR,[{lastDeliveryDay:null},{lastDeliveryDay:{not:'2026-12-18'}}]);
    assert.equal(nextAt,'2026-12-17T23:15:00.000Z');
    assert.equal(pushWindow([],now).nextAt,'2026-12-18T00:12:00.000Z');
});

test('external alert jobs require explicit ownership and production configuration',()=>{
    const {publicKey,privateKey} = webpush.generateVAPIDKeys();
    const env = {ALERTS_DATABASE_URL:'postgres://test',RESEND_API_KEY:'re_fixture',
        EDITION_ALERTS_FROM_EMAIL:'Calendar <test@example.org>',VAPID_PUBLIC_KEY:publicKey,VAPID_PRIVATE_KEY:privateKey};
    const config = {crons:[]};
    validateAlertJob('check',env,config);
    assert.throws(()=>validateAlertJob('check',{...env,VAPID_PRIVATE_KEY:webpush.generateVAPIDKeys().privateKey},config));
    assert.throws(()=>validateAlertJob('check',{...env,ALERTS_DATABASE_URL:''},config));
    for (const mode of ['email','push']) {
        assert.throws(()=>validateAlertJob(mode,env,config));
        const active = {...env,['EXTERNAL_'+mode.toUpperCase()+'_ENABLED']:'true'};
        validateAlertJob(mode,active,config);
        const path = '/api/cron/'+(mode==='email'?'favorite-editions':'favorite-push');
        assert.throws(()=>validateAlertJob(mode,active,{crons:[{path}]}));
    }
});
test('alert batches continue past failed rows and advance by the primary key',async()=>{
    const seen = [];
    const rows = Array.from({length:51},(_,i)=>({id:i+1}));
    const db = {subscriptions:{findMany:({where,take})=>rows.filter(row=>row.id>(where.id?.gt||0)).slice(0,take)}};
    const jobs = [['fixture','subscriptions','id',{},async({row})=>{
        seen.push(row.id);
        if(row.id===2) throw Error('private');
        return 'unchanged';
    }]];
    assert.equal(await processBatches({db,jobs}),false);
    assert.deepEqual(seen,rows.map(row=>row.id));
});

const event = {id:'sample',title:'Prova BTT',source:'FPC',date:'19 JUN 2027',sortDate:'2027-06-19T00:00:00.000Z',link:'https://fpciclismo.pt/prova'};
test('catalogue publishes only projected public data atomically, rejects changes and falls back on corruption',async()=>{
    const rows = new Map();
    const db = {$queryRaw:()=>[{version:'1'}],event:{findMany:()=>[{...event,privateField:'hidden'},{...event,id:'hidden',source:'Quarentena'}]},
        systemLog:{upsert:({create})=>create,findUnique:({where})=>rows.get(where.id)},
        $transaction:writes=>writes.forEach(row=>rows.set(row.id,row))};
    const result = await publishCatalogue(db);
    assert.equal(result.events,1);
    assert.equal(rows.size,5);
    assert.equal(rows.get('operational-catalogue-v1-pending-refresh').message,rows.get('operational-catalogue-v1-events').message);
    const all = await readCatalogue(db,'events');
    assert.equal(all[0].privateField,undefined);
    assert.deepEqual(await catalogueList(db,['2027'],['FPC']),all);
    assert.deepEqual(await catalogueList(db,['2026'],['FPC']),[]);
    assert.deepEqual(await catalogueList(db,[],['Apedalar']),[]);
    rows.get('operational-catalogue-v1-events').details='broken';
    assert.deepEqual(await catalogueList(db,[],['FPC']),all);
    const beforeFailedPublication = structuredClone(rows);
    let version = 1;
    db.$queryRaw=()=>[{version:String(++version)}];
    assert.equal(await readCatalogue(db,'sitemap'),null);
    await assert.rejects(publishCatalogue(db),/alterado/);
    assert.deepEqual(rows,beforeFailedPublication);
});
test('a season refresh preserves previously downloaded history only for the same public sources',()=>{
    let saved;
    const storage = {getItem:()=>saved,setItem:(_,data)=>{saved=data;}};
    const options = {sources:['FPC']};
    const past = {...event,id:'archive',date:'19 JUN 2024',sortDate:'2024-06-19T00:00:00.000Z'};
    saveOfflineCatalogue(storage,[past,event],new Date(),options);
    saveOfflineCatalogue(storage,[event],new Date(),{...options,season:2026});
    assert.deepEqual(JSON.parse(saved).events.map(row=>row.id).sort(),['archive','sample']);
    saveOfflineCatalogue(storage,[],new Date(),{sources:['Apedalar'],season:2026});
    assert.equal(JSON.parse(saved).events.length,0);
});
