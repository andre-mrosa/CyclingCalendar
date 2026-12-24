import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { eventMetaTitle, eventPageStructuredData, SITE_URL } from '../app/lib/seo.js';
import { toPublicEvent } from '../app/lib/publicEvent.js';
import { eventPath } from '../app/lib/eventDiscovery.js';
import { notifyIndexNow } from '../maintenance/indexnow.mjs';

const race = {id:'sample',title:'Passeio de BTT',date:'12 JAN 2027',sortDate:'2027-01-12',
    source:'Apedalar',distrito:'Praça da República, Tavira , Faro',tag:'BTT',link:'https://apedalar.pt/eventos/sample'};

test('a published place and race day enable factual event markup only on eligible pages',()=>{
    const page=eventPageStructuredData(race);
    const item=page.mainEntity;
    assert.equal(item['@type'],'SportsEvent');
    assert.equal(item.url,page.url);
    assert.equal(item.startDate,'2027-01-12');
    assert.deepEqual(item.location.address,{'@type':'PostalAddress', streetAddress:'Praça da República',
        addressLocality:'Tavira',addressRegion:'Faro',addressCountry:'PT'});
    assert.equal(item.image,undefined);
    assert.equal(item.offers,undefined);
    const park=eventPageStructuredData({...race,distrito:'Parque Urbano, Oliveira de Frades , Viseu'});
    assert.equal(park.mainEntity.location.address.streetAddress,undefined);
    for(const override of [{date:'Por definir'}, {date:''}, {title:'Prova cancelada'}, {tag:'E-Sports'},
        {distrito:'Tavira, Faro'}, {distrito:'Parque por confirmar, Tavira, Faro'}, {source:'FPC'},
        {link:'https://apedalar.pt.example.com/eventos/sample'}]) {
        assert.equal(eventPageStructuredData({...race,...override}).mainEntity,undefined);
    }
    assert.ok(eventMetaTitle({...race,title:'Longo nome de prova '.repeat(8)}).length<=65);
});
test('historical FPC records link to the federation without republishing malformed links',()=>{
    const old = {id:'fpc-4ª-resistência-btt-sanguedo-18-FEV-2024',title:'4ª Resistência Btt Sanguedo',
        date:'18 FEV 2024',source:'FPC',link:'http://lap2go'};
    for (const link of ['http://lap2go','http://name@example.org']) {
        assert.equal(toPublicEvent({...old,link}).link,'https://www.fpciclismo.pt/calendario');
    }
    assert.equal(toPublicEvent({...old,source:'Quarentena, FPC'}),null);
    assert.equal(toPublicEvent({...old,id:'unrelated'}),null);
});
test('month controls are scoped to calendar grid and single-month lists',()=>{
    const source=readFileSync(new URL('../app/components/CalendarView.js',import.meta.url),'utf8');
    assert.match(source,/const showMonthNavigation = Boolean\(selectedMonth\) \|\| viewMode === 'calendar'/);
    assert.match(source,/showMonthNavigation && !isInitialLoading[^\n]*\n\s*<nav className=\{styles.monthPager\}/);
    assert.doesNotMatch(readFileSync(new URL('../app/components/CalendarLoading.js',import.meta.url),'utf8'),/<h1/);
});
test('IndexNow restricts changes to public URLs, ignores rechecks and retries rejected batches',async()=>{
    let saved;
    const db={systemLog:{findUnique:()=>saved,upsert:({create})=>{saved=create;}}};
    const batches=[];
    let status=202;
    const run=events=>notifyIndexNow(db,events,{today:'2026-12-23',send:async(url,request)=>{
        assert.equal(url,'https://api.indexnow.org/indexnow');
        const body=JSON.parse(request.body);
        assert.equal(body.host,'www.cyclingcalendar.pt');
        assert.equal(body.keyLocation,SITE_URL+'/'+body.key+'.txt');
        assert.ok(body.urlList.every(url=>url.startsWith(SITE_URL+'/')));
        batches.push(body.urlList);
        return {status};
    }});
    const old={...race,title:'Prova antiga',id:'old',date:'1 FEV 2026',sortDate:'2026-02-01',distrito:'Tavira'};
    await run([race,old]);
    assert.ok(batches[0].includes(SITE_URL+eventPath(race)));
    assert.ok(!batches[0].includes(SITE_URL+eventPath(old)));
    assert.equal((await run([old,{...race,lastVerifiedAt:'2026-12-23'}])).submitted,0);
    const renamed={...race,title:'Passeio BTT renovado'};
    status=429;
    const prior=saved;
    await assert.rejects(run([renamed]),/429/);
    assert.equal(saved,prior);
    status=200;
    await run([renamed]);
    assert.deepEqual(batches[1],batches[2]);
    for (const item of [race,old,renamed]) assert.ok(batches[2].includes(SITE_URL+eventPath(item)));
    await run([{...renamed,distrito:'Aveiro'}]);
    assert.equal(batches[3].length,3);
    await assert.rejects(run([]),/Empty/);
});
