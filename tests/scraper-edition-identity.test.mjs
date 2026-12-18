import test from 'node:test';
import assert from 'node:assert/strict';
import { saveOrMergeEvent, toMinimalScrapedEvent } from '../app/lib/merging/eventMerger.js';
import { isIngestionAlias } from '../app/lib/merging/editionIdentity.js';
import { isSameEvent } from '../app/lib/merging/eventMatcher.js';
import { mergeEvents } from '../app/utils/mergeEvents.js';

function database(initial = []) {
    const rows = structuredClone(initial);
    return {rows, event:{
        findUnique: ({where}) => rows.find(row => row.id === where.id),
        findMany: ({where}) => rows.filter(row => where.OR
            ? row.link === where.OR[0].link || row.extraLinks?.includes(where.OR[1].extraLinks.contains)
            : row.sortDate >= where.sortDate.gte && row.sortDate <= where.sortDate.lte),
        create: ({data}) => { rows.push(data); return data; },
        update: ({where,data}) => Object.assign(rows.find(row => row.id === where.id),data),
    }};
}

const page = slug => 'https://stopandgo.net/events/' + slug;
const examples = [
    ['v-giao-bike-challenge-by-aj-carvalho','V Gião Bike Challenge By Aj Carvalho 2027','Vila do Conde','03 ABR 2027','2027-04-03'],
    ['sao-mamede-granfondo','São Mamede Granfondo 2027','Portalegre','06 JUN 2027','2027-06-06'],
    ['ourem-fatima-granfondo','Ourém Fátima Granfondo 2027','Ourém','10 JUL 2027 a 11 JUL 2027','2027-07-10'],
];
function registration([slug,title,details,date,day], suffix = '') {
    return {id:'stopandgo-' + slug + suffix, title, source:'Stop and Go', details:details + ', Portugal',
        date, sortDate:new Date(day), link:page(slug + suffix)};
}

for (const example of examples) {
    test('a second Stop and Go URL preserves the original record for ' + example[0], async () => {
        const old = registration(example, '-2027');
        if (example === examples[1]) Object.assign(old,{id:'fpc-sao-mamede',source:'FPC, Stop and Go',ambito:'Prova Aberta'});
        const incoming = registration(example);
        assert.equal(isSameEvent(old,incoming),false);
        const db = database([old]);
        const result = await saveOrMergeEvent(db,incoming);
        assert.equal(result.action,'merged');
        assert.equal(result.editionAlias,true);
        assert.equal(result.matchedWith,old.id);
        assert.equal(result.event.link,incoming.link);
        assert.ok(JSON.parse(result.event.extraLinks).some(item => item.link === old.link));
        for (const record of [incoming,registration(example,'-2027'),incoming]) {
            assert.equal((await saveOrMergeEvent(db,record)).action,'updated');
        }
        assert.equal(db.rows.length,1);
        assert.equal(db.rows[0].id,old.id);
        assert.equal(db.rows[0].source,old.source);
    });
}

test('a double year suffix in a secondary link wins over a nearby fuzzy match', async () => {
    const incoming = registration(examples[1]);
    const nearby = {...incoming,id:'other',source:'Apedalar',sortDate:new Date('2027-06-05'),date:'05 JUN 2027',link:'https://apedalar.pt/eventos/other'};
    const old = {...incoming,id:'combined',title:'São Mamede Granfondo',source:'Cabreira, Stop and Go, FPC',
        link:'https://cabreirasolutions.com/evento/sao-mamede-granfondo/',
        extraLinks:JSON.stringify([{link:incoming.link + '-2027-2027'}])};
    const db = database([nearby,old]);
    assert.equal((await saveOrMergeEvent(db,incoming)).matchedWith,old.id);
    assert.deepEqual(db.rows[0],nearby);
});

test('an FPC listing recognises a previously combined organizer record without a shared registration link', async () => {
    const combined = {...registration(examples[1],'-2027'),source:'Stop and Go, FPC'};
    const official = {...combined,id:'fpc-mamede',title:'São Mamede Granfondo',source:'FPC',
        details:'Portalegre',link:'https://www.fpciclismo.pt/calendario'};
    const db = database([combined]);
    for (let n=0; n<2; n++) assert.equal((await saveOrMergeEvent(db,official)).matchedWith,combined.id);
    assert.equal(db.rows.length,1);
    assert.equal(db.rows[0].link,combined.link);
    assert.equal(isIngestionAlias({...combined,id:'fpc-independent'},official),false);
});

test('the edition rule rejects different venues, stages, years, scopes, sports, end dates and ambiguous places', async () => {
    const original = {...registration(examples[2],'-2027'),ambito:'Prova Aberta'};
    const incoming = {...registration(examples[2]),ambito:'Prova Aberta'};
    for (const change of [{details:'Lagos'}, {title:incoming.title + ' Etapa 2'}, {link:incoming.link+'-2028'},
        {link:incoming.link+'-2'}, {ambito:'Internacional'}, {date:'10 JUL 2027'}, {sortDate:new Date('2028-07-10')},
        {source:'Quarentena'}]) assert.equal(isIngestionAlias(original,{...incoming,...change}),false);
    const generic = {title:'Desafio do Vale',details:'Ourém'};
    assert.equal(isIngestionAlias({...original,...generic,tag:'BTT'}, {...incoming,...generic,tag:'Estrada'}),false);
    assert.equal(isIngestionAlias({...original,details:'A definir'},{...incoming,details:'A definir'}),false);
    const db = database([original]);
    await saveOrMergeEvent(db,{...incoming,sortDate:new Date('2028-07-10'),date:'10 JUL 2028',title:'Ourém Fátima Granfondo 2028'});
    assert.equal(db.rows.length,2);
});

test('multiple matching editions require review and cause no writes', async () => {
    const rows = [registration(examples[0],'-2027'), registration(examples[0],'-2027-2027')];
    const db = database(rows);
    await assert.rejects(saveOrMergeEvent(db,registration(examples[0])),/Revisão necessária/);
    assert.deepEqual(db.rows,rows);
});

const federation = {id:'fpc-fresh',title:'Volta da Serra - Sub17',source:'FPC',tag:'Estrada',details:'Moura',
    date:'28 FEV 2027',sortDate:new Date('2027-02-28'),link:'https://www.fpciclismo.pt/calendario'};
test('a complete FPC snapshot moves a unique race across months while retaining its ID on subsequent runs',async()=>{
    const old = {...federation,id:'fpc-before',date:'07 MAR 2027',sortDate:new Date('2027-03-07')};
    const db=database([old]);
    for (let n=0;n<3;n++) {
        const result=await saveOrMergeEvent(db,federation,{fpcSeason:[federation]});
        assert.equal(result.dateRevised,n===0);
        assert.equal(result.event.id,old.id);
        assert.equal(result.event.date,federation.date);
        assert.equal(db.rows.length,1);
    }
    for(const season of [null, [old,federation], [federation,{...old,id:'fpc-second'}]]) {
        assert.equal(isIngestionAlias(old,federation,season),false);
    }
    for(const changed of [{details:'Mora'},{title:'Volta da Serra - Sub19'},{tag:'BTT'},{source:'Quarentena'}]) {
        assert.equal(isIngestionAlias({...old,...changed},federation,[federation]),false);
    }
});

test('a revised start in a multi-day FPC race must share a boundary and a unique title',()=>{
    const fresh={...federation,date:'28 FEV 2027 a 03 MAR 2027'};
    const old={...fresh,id:'fpc-old',date:'27 FEV 2027 a 03 MAR 2027',sortDate:new Date('2027-02-27')};
    assert.ok(isIngestionAlias(old,fresh,[fresh]));
    assert.ok(!isIngestionAlias({...old,date:'27 FEV 2027 a 02 MAR 2027'},fresh,[fresh]));
    assert.ok(!isIngestionAlias(old,fresh,[fresh,old]));
});

test('a previously unseen Granfondo uses the FPC Sunday in both orders and on repeated organizer imports',async()=>{
    const sun={...federation,title:'Granfondo Serra Azul',tag:'Granfondo',ambito:'Prova Aberta'};
    const both={...sun,id:'sg-new',title:'Grandfondo Serra Azul 2027',details:'Moura, Portugal',source:'Stop and Go',
        date:'27 FEV 2027 a 28 FEV 2027',sortDate:new Date('2027-02-27'),link:page('serra-azul-2027')};
    for(const pair of [[both,sun],[sun,both]]) {
        const editions=mergeEvents(pair);
        assert.equal(editions.length,1);
        assert.equal(editions[0].date,sun.date);
        const db=database();
        for(const row of [...pair,both,sun,both]) await saveOrMergeEvent(db,row);
        assert.equal(db.rows.length,1);
        assert.equal(db.rows[0].date,sun.date);
        assert.equal(db.rows[0].sortDate.toISOString(),sun.sortDate.toISOString());
        assert.equal(db.rows[0].link,both.link);
    }
    for(const change of [{date:'27 FEV 2027'}, {title:both.title+' Kids'}, {details:'Mora'}, {tag:'BTT'}, {ambito:'Internacional'}]){
        assert.equal(mergeEvents([sun,{...both,...change}]).length,2);
    }
});

test('similarity cannot join different races, stages, distances or recurring dates',()=>{
    const entry={...federation,id:'sg',source:'Stop and Go',link:page('race')};
    for (const change of [{date:'27 FEV 2027',sortDate:new Date('2027-02-27')},{details:'Mora'},
        {title:'Volta da Serra - Sub19'}, {title:entry.title+' 50km'}, {title:entry.title+' Etapa 2'}]) {
        assert.equal(isSameEvent(federation,{...entry,...change}),false);
    }
    assert.equal(toMinimalScrapedEvent({...entry,tag:'',title:'Desafio dos Lagos',details:'Pista Municipal'}).tag,undefined);
});

test('a full re-read cannot replace the registration location with a region',async()=>{
    const combined={...federation,source:'FPC, Stop and Go',link:page('race')};
    const db=database([combined]);
    await saveOrMergeEvent(db,{...federation,details:'Alentejo'});
    assert.equal(db.rows[0].details,'Moura');
    assert.equal(db.rows[0].link,combined.link);
});

test('a failed discipline lookup cannot clear a previously confirmed sport',async()=>{
    const db=database([federation]);
    await saveOrMergeEvent(db,{...federation,tag:''},{preserveDiscipline:true});
    assert.equal(db.rows[0].tag,'Estrada');
});
