import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeEvents } from '../app/utils/mergeEvents.js';
import { filterEvents } from '../app/utils/filterEvents.js';
import { saveOfflineCatalogue } from '../app/utils/offlineSnapshot.js';
import { publishCatalogue, readCatalogue } from '../app/lib/publicCatalogue.js';
import { toPublicEvent } from '../app/lib/publicEvent.js';
import { isIngestionAlias } from '../app/lib/merging/editionIdentity.js';

const race = {
    id: 'sg-torres', source: 'Stop and Go', title: 'Granfondo Torres Vedras 2027',
    date: '17 ABR 2027 a 18 ABR 2027', sortDate: '2027-04-17T00:00:00Z',
    link: 'https://stopandgo.net/events/granfondo-torres-vedras',
    distrito: 'Torres Vedras, Portugal', tag: 'Granfondo', ambito: 'Prova Aberta',
    lastVerifiedAt: '2026-10-12T00:00:00Z',
};
const updated = { ...race, id: 'sg-updated', link: race.link + '-2027-2027', lastVerifiedAt: '2026-12-10T00:00:00Z' };

test('a joint FPC listing with only the organizer URL preserves the matching race day and both IDs',()=>{
    const a={...race,id:'cabreira-granfondo-serra-dossa-2027-2027',source:'Cabreira, FPC, Stop and Go',
        date:'10 OUT 2027',sortDate:'2027-10-10',distrito:'Redondo',title:'GRANFONDO SERRA D’OSSA 2027',
        link:'https://cabreirasolutions.com/evento/granfondo-serra-dossa-2027/'};
    const b={...a,id:'fpc-granfondo-serra-d’ossa-10-OUT-2027',source:'FPC, Stop and Go',
        distrito:'Redondo, Portugal',title:'Granfondo Serra D’Ossa',link:'https://stopandgo.net/events/granfondo-serra-dossa'};
    for(const pair of [[a,b],[b,a]]){
        const merged=mergeEvents(pair);
        assert.equal(merged.length,1);
        assert.deepEqual(new Set(merged[0]._allIds),new Set([a.id,b.id]));
        assert.equal(isIngestionAlias(...pair),true);
    }
    for(const change of [{distrito:'Borba'},{link:b.link+'-2028'},{link:b.link+'-2'},
        {escaloes:['Sub-23']},{title:b.title+' Kids'},{extraLinks:[{link:b.link+'-outro'}]}]){
        assert.equal(isIngestionAlias(a,{...b,...change}),false);
        assert.equal(mergeEvents([a,{...b,...change}]).length,2);
    }
});

test('the revised 2027 Volta ao Alentejo retains both FPC IDs and the UCI dates', () => {
    const volta = day => ({id:'fpc-volta-ao-alentejo-'+day+'-MAR-2027-a-21-MAR-2027',source:'FPC',title:'Volta ao Alentejo',
        date:day+' MAR 2027 a 21 MAR 2027',sortDate:'2027-03-'+day,tag:'Estrada',link:'https://www.fpciclismo.pt/calendario'});
    const [old,actual]=[volta(17),volta(18)];
    for (const pair of [[old,actual],[actual,old]]) {
        const result=mergeEvents(pair);
        assert.equal(result.length,1);
        assert.equal(result[0].date,actual.date);
        assert.equal(result[0]._allIds.length,2);
    }
    assert.equal(toPublicEvent(old).date,actual.date);
    assert.equal(isIngestionAlias(old,actual),true);
    assert.equal(mergeEvents([old,{...actual,id:'fpc-different-stage'}]).length,2);
});

test('a verified Saturday check-in and the federation Sunday start produce one race with all three IDs', () => {
    const listing = {...race, title:'Ourém Fátima Granfondo 2027', distrito:'Ourém, Portugal',
        link:'https://stopandgo.net/events/ourem-fatima-granfondo', date:'10 JUL 2027 a 11 JUL 2027', sortDate:'2027-07-10'};
    const sunday = {...listing,id:'fpc-ourem',source:'FPC',link:'https://www.fpciclismo.pt/calendario',
        date:'11 JUL 2027',sortDate:'2027-07-11',distrito:'Ourém',title:'Bikeservice Granfondo'};
    const alt = {...listing,id:'second-link',link:listing.link+'-2027'};
    for (const events of [[listing,alt,sunday],[sunday,listing,alt]]) {
        const editions = mergeEvents(events);
        assert.equal(editions.length,1);
        assert.equal(editions[0].date,sunday.date);
        assert.equal(editions[0]._allIds.length,3);
    }
    assert.equal(isIngestionAlias(sunday,listing),true);
    assert.equal(toPublicEvent({...listing,sortDate:new Date(listing.sortDate)}).sortDate,'2027-07-11T00:00:00.000Z');
    for (const change of [{date:'10 JUL 2027'}, {title:'Ourém Fátima Granfondo Kids'}, {distrito:'Outro'},
        {date:'10 JUL 2027 a 12 JUL 2027'}, {ambito:'Taça de Portugal'}]) {
        assert.equal(mergeEvents([{...listing,...change},sunday]).length,2);
    }
});

test('Tomar uses the Sunday start, while real stages and cup rounds on adjacent days remain separate', () => {
    const tom = {...race,title:'Grandfondo Médio Tejo 2027',link:'https://stopandgo.net/events/grandfondo-medio-tejo-2027',distrito:'Tomar',date:'22 MAI 2027 a 23 MAI 2027',sortDate:'2027-05-22'};
    const sun = {...tom,id:'fpc-tomar',title:'Granfondo Médio Tejo',source:'FPC',date:'23 MAI 2027',sortDate:'2027-05-23'};
    assert.equal(mergeEvents([tom,sun]).length,1);
    assert.equal(toPublicEvent(tom).date,sun.date);
    assert.equal(mergeEvents([{...tom,title:'5.ª Taça de Portugal BMX',date:'22 MAI 2027'},{...sun,title:'6.ª Taça de Portugal BMX'}]).length,2);
    assert.equal(toPublicEvent(race).date,race.date);
});

test('Stop and Go aliases retain original IDs, links and offline favourites whichever record comes first', () => {
    for (const pair of [[race,updated],[updated,race]]) {
        const editions = mergeEvents(pair);
        assert.equal(editions.length, 1);
        assert.equal(editions[0].id, updated.id);
        assert.deepEqual(new Set(editions[0].extraLinks.map(item => item.link)), new Set(pair.map(e => e.link)));
        let rows;
        saveOfflineCatalogue({setItem: (_, value) => {rows = JSON.parse(value).events;}}, editions);
        assert.deepEqual(new Set(rows[0].aliases), new Set([race.id, updated.id]));
    }
});

test('same-day events at different venues, different stages, years and date ranges stay separate', () => {
    for (const change of [
        {distrito: 'Pombal'}, {link: race.link + '-2028'}, {title: race.title + ' Etapa 2'},
        {date: '17 ABR 2027'}, {date: '24 ABR 2027', sortDate:'2027-04-24T00:00:00Z'},
        {date: '17 ABR 2028', sortDate:'2028-04-17T00:00:00Z'},
    ]) assert.equal(mergeEvents([race, {...updated,...change}]).length, 2, JSON.stringify(change));
});

test('a federation listing and organizer may differ by edition year and country suffix', () => {
    const fpc = {...race, id:'fpc-torres', source:'FPC', title:'Granfondo Torres Vedras', distrito:'Torres Vedras', link:'https://www.fpciclismo.pt/calendario'};
    const organizer = {...updated, source:'Cabreira, Stop and Go, FPC'};
    assert.equal(mergeEvents([fpc, organizer]).length, 1);
    assert.equal(mergeEvents([fpc, {...organizer, id:'fpc-second'}]).length, 2);
    assert.equal(mergeEvents([fpc, {...organizer, distrito:'Pombal'}]).length, 2);
});

test('refreshing the federation calendar does not alternate the public race name or the preferred ID',()=>{
    const organizer = {...race, title:'Grandfondo Torres Vedras 2027'};
    const official = {...race, id:'fpc-torres', source:'FPC', title:'Granfondo Torres Vedras', distrito:'Torres Vedras',
        link:'https://www.fpciclismo.pt/calendario', lastVerifiedAt:'2027-01-30T00:00:00Z'};
    for (const pair of [[official,organizer],[organizer,official]]) {
        const [edition]=mergeEvents(pair);
        assert.equal(edition.title,organizer.title);
        assert.equal(edition.id,organizer.id);
        assert.equal(edition.lastVerifiedAt,official.lastVerifiedAt);
        assert.equal(edition._allIds.length,2);
    }
});

test('verified Ourique name change retains both scope filters without merging different categories', () => {
    const open = {...race, id:'fpc-open', title:'Alentejo Gravel', tag:'Gravel', source:'FPC', distrito:'Ourique',
        date:'07 NOV 2027', sortDate:'2027-11-07T00:00:00Z', link:'https://www.fpciclismo.pt/calendario'};
    const uci = {...open, id:'fpc-uci', title:'UCI Alentejo Gravel', ambito:'Internacional'};
    const editions = mergeEvents([open, uci]);
    assert.equal(editions.length, 1);
    assert.equal(filterEvents(editions,{searchTerm:'UCI Alentejo'}).length,1);
    for (const selectedAmbito of [open.ambito,uci.ambito]) assert.equal(filterEvents(editions,{selectedAmbito}).length,1);
    assert.equal(mergeEvents([open, {...uci, escaloes:['Elite']}]).length, 2);
});

test('Leiria Region remains searchable under either published location and title', () => {
    const fpc = {...race, id:'fpc-leiria', source:'FPC', title:'UCI Granfondo Leiria Region',
        date:'27 FEV 2027 a 28 FEV 2027', sortDate:'2027-02-27T00:00:00Z', distrito:'Leiria',
        ambito:'Internacional', link:'https://www.fpciclismo.pt/calendario'};
    const organizer = {...fpc, id:'cabreira-leiria', source:'Cabreira, Stop and Go, FPC', distrito:'Pombal, Portugal',
        title:'Granfondo Leiria Region - Terras de Sicó 2027', link:'https://stopandgo.net/events/granfondo-leiria-region-2027'};
    const editions = mergeEvents([fpc, organizer]);
    assert.equal(editions.length,1);
    for (const selectedLocation of ['Leiria','Pombal']) {
        assert.equal(filterEvents(editions,{selectedLocation,searchTerm:'Terras de Sicó'}).length,1);
    }
});

test('public indexes use one edition while the source catalogue retains both records', async () => {
    const rows = new Map();
    const db = {$queryRaw:()=>[{version:'1'}], event:{findMany:()=>[race,updated]},
        systemLog:{upsert:({create})=>create,findUnique:({where})=>rows.get(where.id)},
        $transaction:writes=>writes.forEach(row=>rows.set(row.id,row))};
    await publishCatalogue(db);
    assert.equal((await readCatalogue(db,'events')).length,2);
    assert.equal((await readCatalogue(db,'discovery')).length,1);
    assert.equal((await readCatalogue(db,'sitemap')).paths.filter(path=>path.startsWith('/provas/')).length,1);
    rows.get('operational-catalogue-v1-discovery').message = '1';
    assert.equal(await readCatalogue(db,'discovery'),null);
});
