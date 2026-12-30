import test from 'node:test';
import assert from 'node:assert/strict';
import {createCatalogueStore,publicRows} from '../app/utils/browserCatalogue.js';
import {initialAccount} from '../app/lib/initialAccount.js';
import {seedAccount,takeInitial} from '../app/utils/initialAccount.js';
import {readGoogleCalendar} from '../app/lib/googleIncremental.js';
import {fixtureModule} from './fixtureModule.mjs';
import {createHash} from 'node:crypto';
import {freeDates} from '../app/utils/season.js';

test('free dates respect weekends, multi-day races, aliases, blocked and partial dates',()=>{
    const make=(id,day,tag='BTT')=>({id,title:'Prova '+id,tag,source:'FPC',date:day+' MAI 2027',sortDate:'2027-05-'+day+'T00:00:00Z'});
    const agenda=[{event:make('saved','23'),start:'2027-05-23',end:'2027-05-23'}];
    const list=[make('x','22'),make('saved','29'),make('past','15'),make('full','30','Estrada'),
        make('preferred','29'),{...make('alias','29'),_allIds:['saved']},
        {...make('cross','21'),date:'21 MAI 2027 a 23 MAI 2027'},
        {id:'partial',title:'Unconfirmed',date:'MAI 2027',tag:'BTT'}];
    const pick=(weekends=[],month=null)=>freeDates(list,agenda,weekends,'2027-05-17',month,e=>e.tag).map(row=>row.event.id);
    assert.deepEqual(pick(),['preferred','full']);
    assert.deepEqual(pick(['2027-05-30']),[]);
    assert.deepEqual(pick([],'2027-06'),[]);
});

test('the preview prioritises different series and non-overlapping dates without losing alternatives',()=>{
    const race=(id,title,date)=>({id,title,date,tag:'BTT',source:'FPC'});
    const events=[race('1','Passeio BTT','02 JAN 2027'),race('2','Passeio BTT','09 JAN 2027'),
        race('3','Etapas','15 JAN 2027 a 17 JAN 2027'),race('4','Maratona','16 JAN 2027'),race('5','Gravel','24 JAN 2027')];
    const results=freeDates(events,[],[],'2026-12-30',null,e=>e.tag);
    assert.deepEqual(results.map(r=>r.event.id),['1','3','5','2','4']);
});

test('consented analytics batches combine repeated actions without accepting private paths',async()=>{
    const writes=[];
    const api=await fixtureModule('../app/api/analytics/track/route.js',{
        'next/headers':{cookies:async()=>({get:name=>name==='cc_analytics_consent'?{value:'accepted-v1'}:undefined})},
        '@/app/lib/db':{prisma:{analyticsAggregate:{upsert:({create})=>writes.push(create),deleteMany:async()=>{}},$transaction:async()=>{}}},
        '@/app/lib/analyticsConsent':await import('../app/lib/analyticsConsent.js'),
        '@/app/lib/analyticsAggregate':await import('../app/lib/analyticsAggregate.js')
    });
    const entry={type:'PAGE_VIEW',path:'/'};
    const body=JSON.stringify({batch:[entry,entry,{...entry,path:'/admin'},{type:'SESSION_START'}]});
    assert.equal((await api.POST(new Request('https://test.invalid',{method:'POST',body}))).status,204);
    assert.deepEqual(writes.map(r=>[r.type,r.count]),[['PAGE_VIEW',2],['SESSION_START',1]]);
});

const events=[{id:'a',title:'Prova',source:'FPC',date:'5 MAI 2027'},{id:'b',title:'BTT',source:'Apedalar',date:'1 JAN 2024'}];

test('one shared public download survives reload and applies filters without another API call',async()=>{
    let n=0,snapshot;
    const disk=async value=>value?(snapshot=value):snapshot;
    const download=async()=>({revision:String(++n),events});
    const first=createCatalogueStore({disk,download});
    await Promise.all([first.read(),first.read()]);
    assert.equal(n,1);
    const second=createCatalogueStore({disk,download});
    assert.deepEqual(publicRows(await second.read(),'2026,2027',['FPC','Apedalar']),[events[0]]);
    assert.equal(second.expect('1'),false);
    assert.deepEqual(publicRows(await second.read(),'all',['Apedalar']),[events[1]]);
    assert.equal(n,1);
    assert.equal(second.expect('2'),true);
    await Promise.all([second.read(),second.read()]);
    assert.equal(n,2);
    assert.equal(snapshot.revision,'2');
    assert.deepEqual(Object.keys(snapshot).sort(),['checked','events','revision']);
});
test('blocked storage, stale data and broken downloads recover without persisting an empty list',async()=>{
    let n=0;
    const store=createCatalogueStore({disk:()=>{throw Error('blocked');},download:async()=>({revision:'new',events:++n===1?[]:events})});
    await assert.rejects(store.read());
    assert.deepEqual(await store.read(),events);
    assert.equal(n,2);
    const stale=createCatalogueStore({disk:async()=>({events,revision:'old',checked:0}),download:async()=>({revision:'new',events:[events[1]]})});
    assert.deepEqual(await stale.read(),[events[1]]);
});
test('account starts share session but keep private planning, weekends and edition data scoped and one-use',async()=>{
    let reads=0;
    const db={eventParticipation:{findMany:async q=>[{eventId:q.where.userId,plan:q.select.plan}]},
        seasonWeekend:{findMany:async()=>[{sunday:'2027-05-23'}]},favoriteEditionPreference:{findUnique:async()=>null}};
    const load=()=>{reads++;return events;};
    const initial=await initialAccount(db,{id:'A'},'season',load);
    assert.equal(reads,0);
    seedAccount('A',initial);
    assert.equal(takeInitial('B','planning',true),undefined);
    assert.equal(takeInitial('A','planning',false),undefined);
    assert.deepEqual(takeInitial('A','planning',true),{states:[{eventId:'A',plan:true}],weekends:['2027-05-23']});
    assert.equal(takeInitial('A','planning',true),undefined);
    assert.equal(takeInitial('A','editions').follow,false);
    db.favoriteEditionPreference.findUnique=async()=>{throw Error('temporary');};
    const fallback=await initialAccount(db,{id:'B'},'list',load);
    assert.equal(fallback.editions,undefined);
    assert.deepEqual(fallback.planning,{states:[{eventId:'B',plan:false}]});
});
test('Google pages, additions, cancellation by provider ID, expired tokens and account separation',async t=>{
    const secret=process.env.BETTER_AUTH_SECRET;
    process.env.BETTER_AUTH_SECRET='synthetic-key-for-isolated-tests-only';
    t.after(()=>{if(secret===undefined)delete process.env.BETTER_AUTH_SECRET;else process.env.BETTER_AUTH_SECRET=secret;});
    const event=id=>({id:'g'+id,summary:'test',start:{date:'2027-05-23'},extendedProperties:{private:{cyclingCalendarEventId:id}}});
    const calls=[];
    let expire=false;
    t.mock.method(globalThis,'fetch',async url=>{
        const {pathname,searchParams:p}=new URL(url);
        calls.push(url);
        if(pathname.endsWith('calendarList'))return Response.json({items:[{id:'calendar',summary:'Cycling Calendar'}]});
        if(p.has('syncToken')){
            if(expire)return new Response(null,{status:410});
            return Response.json({items:[{id:'ga',status:'cancelled'},event('c')],nextSyncToken:'delta'});
        }
        if(p.has('pageToken'))return Response.json({items:[event('b')],nextSyncToken:'start'});
        return Response.json({items:[event('a'),{summary:'unrelated',id:'other'}],nextPageToken:'two'});
    });
    const first=await readGoogleCalendar('oauth-test','one',null);
    assert.deepEqual(first.markedEventIds,['a','b']);
    assert.equal(calls.length,3);
    assert.ok(first.cursor);
    assert.doesNotMatch(JSON.stringify(first),/unrelated|oauth-test/);
    const next=await readGoogleCalendar('oauth-test','one',first.cursor);
    assert.equal(calls.length,4);
    assert.deepEqual(next.markedEventIds,['b','c']);
    assert.equal(next.markedEntries.a,undefined);
    const other=await readGoogleCalendar('oauth-test','two',next.cursor);
    assert.deepEqual(other.markedEventIds,['a','b']);
    expire=true;
    const refreshed=await readGoogleCalendar('oauth-test','one',next.cursor);
    assert.deepEqual(refreshed.markedEventIds,['a','b']);
    assert.equal(calls.length,11);
});
test('a publisher token only authorizes one refresh of the calendar tag',async t=>{
    const prev=process.env.VERCEL_ENV;process.env.VERCEL_ENV='production';
    t.after(()=>{if(prev===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=prev;});
    const token='7'.repeat(64);
    let digest=createHash('sha256').update(token).digest('hex');
    let purges=0;
    const route=await fixtureModule('../app/api/catalogue/publish/route.js',{
        '../../../lib/db':{prisma:{systemLog:{deleteMany:async({where})=>{
            if(where.details!==digest)return {count:0};
            digest=null;return {count:1};
        }}}},
        'next/cache':{revalidateTag:tag=>{assert.equal(tag,'calendar-events');purges++;}}
    });
    const post=key=>route.POST(new Request('https://test.invalid',{method:'POST',headers:{authorization:'Bearer '+key}}));
    assert.equal((await post('invalid')).status,403);
    assert.equal((await post('6'.repeat(64))).status,403);
    assert.equal((await post(token)).status,204);
    assert.equal((await post(token)).status,403);
    assert.equal(purges,1);
});
