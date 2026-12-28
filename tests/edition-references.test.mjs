import test from 'node:test';
import assert from 'node:assert/strict';
import {editionReference,references} from '../app/lib/editionReferences.js';
import {toPublicEvent} from '../app/lib/publicEvent.js';
import {eventPageStructuredData} from '../app/lib/seo.js';
import {indexSnapshot,venueCoverage} from '../maintenance/indexnow.mjs';
import {accessPolicy,collectPrimaryFacts} from '../maintenance/primary-facts.mjs';
import {confirmsReference,organizerPages} from '../maintenance/fpc-organizers.mjs';

const fpc={id:'fpc-test',source:'FPC',link:'https://www.fpciclismo.pt/calendario'};
const anadia={...fpc,title:'Campeonato Europeu de Pista - Sub19 e Sub23',tag:'Pista',distrito:'Anadia',
    date:'12 JUL 2027 a 18 JUL 2027',sortDate:'2027-07-12'};
const penafiel={...fpc,id:'cross',title:'Campeonato Nacional de Ciclocrosse',tag:'Ciclocrosse',distrito:'Penafiel',
    date:'09 JAN 2027 a 10 JAN 2027',sortDate:'2027-01-09'};
const algarve={...fpc,id:'road',title:'Volta ao Algarve em Bicicleta',tag:'Estrada',distrito:'Algarve',
    date:'17 FEV 2027 a 21 FEV 2027',sortDate:'2027-02-17'};
const announcement={title:'Notícias | Volta ao Algarve',
    text:'entre 17 e 21 de fevereiro de 2027. A 53.ª Volta ao Algarve realiza-se de 17 a 21 de fevereiro de 2027. 2026 185,6Km'};
const robots='User-agent: *\nDisallow: /calendar/action~week/\nDisallow: /*controller=ai1ec_exporter_controller*';

test('editorial venues refine only the exact physical edition and have no inferred street',()=>{
    for(const [event,key,venue] of [[anadia,'anadia','Velódromo Nacional'],[penafiel,'penafiel','Parque da Cidade de Penafiel']]){
        const row=toPublicEvent(event);
        assert.equal(editionReference(row),references[key].url);
        const place=eventPageStructuredData(row).mainEntity.location;
        assert.equal(place.name,venue);
        assert.equal(place.address.streetAddress,undefined);
        assert.ok(place.address.addressLocality.includes(event.distrito));
        for(const change of [{title:'Outro evento'},{tag:'BTT'},{distrito:'Porto'},{source:'Organizador'},
            {sortDate:'2027-02-10'},{date:'10 AGO 2027'},{title:event.title+' (anulado)'}]){
            const other=toPublicEvent({...event,...change});
            assert.equal(editionReference(other),null);
            assert.equal(eventPageStructuredData(other).mainEntity,undefined);
        }
    }
    const updated=toPublicEvent({...penafiel,distrito:'Parque da Cidade Nova, Penafiel'});
    assert.equal(updated.distrito,'Parque da Cidade Nova, Penafiel');
});

test('organizer references do not replace registration links or become automated crawl targets',()=>{
    const event={...fpc,source:'Stop and Go, FPC, Cabreira',link:'https://stopandgo.net/events/test',
        title:'Grandfondo Médio Tejo 2027',tag:'Granfondo',date:'23 MAI 2027',sortDate:'2027-05-23',distrito:'Tomar, Portugal'};
    assert.equal(editionReference(event),references.tomar.url);
    assert.equal(event.link,'https://stopandgo.net/events/test');
    assert.equal(editionReference({...event,source:'FPC'}),null);
    assert.equal(editionReference({...event,link:references.tomar.url}),null);
    const all=new Set(organizerPages.map(source=>source.url));
    for(const ref of Object.values(references)){
        assert.equal(all.has(ref.url),!!ref.check);
        assert.equal(new URL(ref.url).protocol,'https:');
    }
});

test('a calendar export wildcard is respected without blocking unrelated public paths',()=>{
    assert.ok(accessPolicy(robots,'/pt/news/').allowed);
    for(const path of ['/calendar/action~week/','/pt/?controller=ai1ec_exporter_controller','/controller=ai1ec_exporter_controller/','/path%20']){
        assert.equal(accessPolicy(robots,path).allowed,false);
    }
    assert.equal(accessPolicy(robots+'\nDisallow: /pt/','/pt/news/').allowed,false);
    assert.equal(accessPolicy('User-agent: *\nDisallow: /*','/pt/').allowed,false);
});

test('only the correct series, season, round and location support an iXS announcement',()=>{
    const page={title:'iXS Downhill Cup - Preview Race Calendar 2027',
        text:'EDC Race Calendar 2027 - iXS European Downhill Cup EDC #1 Santiago de Besteiros. The event will take place in Santiago de Besteiros, Portugal.'};
    assert.ok(confirmsReference('ixs',page));
    for(const bad of ['2027','EDC #1','Portugal','Santiago de Besteiros']){
        assert.equal(confirmsReference('ixs',{...page,text:page.text.replace(bad,'other')}),false);
    }
    assert.equal(confirmsReference('algarveTour',{...announcement,text:announcement.text.replace('17 a 21','17 a 22')}),false);
});

test('an automatic announcement needs a recent matching check and cannot create inferred event data',async()=>{
    const writes=[],urls=[];
    const db={event:{findMany:async()=>[algarve],updateMany:async({data})=>{writes.push(data.raceFacts);return {count:1}}}};
    const read=async(url,{redirects})=>{
        assert.equal(redirects,0);urls.push(url);
        const policy=url.endsWith('/robots.txt');
        return {contentType:policy?'text/plain':'text/html',buffer:Buffer.from(policy?robots:'<title>'+announcement.title+'</title><p>'+announcement.text+'</p>')};
    };
    await collectPrimaryFacts(db,{read,now:new Date('2026-12-28T15:00:00Z'),wait:async()=>{}});
    assert.deepEqual(urls,['https://voltaaoalgarve.com/robots.txt',references.algarveTour.url]);
    const facts={...writes[0],checkedAt:new Date(Date.now()-10000).toISOString()};
    assert.equal(facts.referenceOnly,true);
    const row=toPublicEvent({...algarve,raceFacts:facts});
    assert.equal(editionReference(row),references.algarveTour.url);
    assert.equal(row.raceFacts,undefined);
    assert.equal(eventPageStructuredData(row).mainEntity,undefined);
    const before=toPublicEvent(algarve);
    assert.notDeepEqual(indexSnapshot([before],'2026-12-28'),indexSnapshot([row],'2026-12-28'));
    const stats=venueCoverage([row,toPublicEvent(penafiel)],'2026-12-28');
    assert.equal(stats.upcoming.references,2);
    assert.equal(stats.upcoming.checkedLinks,1);
    assert.equal(stats.upcoming.marked,1);
    for(const change of [{sourceUrl:'https://other.invalid/'},{checkedAt:'2000-01-01'},{origin:'feed'},{endDay:'2027-02-24'}]){
        assert.equal(editionReference(toPublicEvent({...algarve,raceFacts:{...facts,...change}})),null);
    }
    db.event.findMany=async()=>[{...algarve,raceFacts:{origin:'organizer'}}];
    await collectPrimaryFacts(db,{read,now:new Date('2026-12-28T15:00:00Z'),wait:async()=>{}});
    assert.equal(urls.length,2);
    assert.equal(writes.length,1);
});
