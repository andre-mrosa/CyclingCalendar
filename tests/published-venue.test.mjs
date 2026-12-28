import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from 'cheerio';
import { publicVenue } from '../app/lib/publishedVenue.js';
import { regulationVenue, structuredVenue } from '../app/lib/scrapers/structuredVenue.js';
import { eventPageStructuredData } from '../app/lib/seo.js';
import { saveOrMergeEvent, toMinimalScrapedEvent } from '../app/lib/merging/eventMerger.js';
import { toPublicEvent } from '../app/lib/publicEvent.js';
import { venueCoverage } from '../maintenance/indexnow.mjs';
import { withRaceDay } from '../app/lib/merging/raceWeekend.js';

const race = {id:'sg-teste',title:'Passeio de BTT',date:'12 JAN 2027',sortDate:'2027-01-12',
    source:'Stop and Go',details:'Maia, Portugal',tag:'BTT',link:'https://stopandgo.net/events/teste'};
const meta = {'@type':'SportsEvent',name:race.title,startDate:'2027-01-12T09:00:00+00:00',
    location:{'@type':'Place',name:'Pavilhão Municipal',address:{'@type':'PostalAddress',
        streetAddress:'Rua do Parque',addressLocality:'Maia',addressCountry:'PT'}}};
const markup = data => load('<script type="application/ld+json">'+JSON.stringify(data)+'</script>');
const apedalar = {...race,source:'Apedalar',link:'https://apedalar.pt/eventos/teste'};
const fpc = {...race,source:'FPC',link:'https://www.fpciclismo.pt/calendario'};

test('a regulation needs two independent explicit start labels and a matching dated edition',()=>{
    const event={...race,title:'Granfondo Teste 2027',source:'Cabreira',link:'https://cabreirasolutions.com/evento/teste/'};
    const html='<p>Evento realizado no dia 12 de janeiro de 2027. Terá início às 9h00 em Maia, em Praça do Município, Maia | GPS</p>'+
        '<p>Zona de partida situada em Praça do Município, Maia | mapa</p>';
    assert.equal(regulationVenue(load(html),event),'Praça do Município, Maia');
    const noYear={...event,title:'Granfondo Teste',link:'https://cabreirasolutions.com/evento/granfondo-teste-2027/'};
    assert.equal(regulationVenue(load(html),noYear),'Praça do Município, Maia');
    assert.equal(regulationVenue(load(html),{...noYear,title:'Granfondo Teste 2026'}),null);
    assert.equal(regulationVenue(load(html),{...noYear,title:'Granfondo Outro'}),null);
    for (const bad of [html.replace('12 de','15 de'),html.replace('9h00 em Maia','9h00 em Porto'),
        html.replace('Zona de partida','Chegada'),html.replace('partida situada','partida alternativa situada'),
        html.replace('Praça do Município','Rua Nova'), html+html]) {
        assert.equal(regulationVenue(load(bad),event),null);
    }
});

test('a later registration header keeps a verified start only for the same town and date',async()=>{
    const cab={...race,source:'Cabreira',link:'https://cabreirasolutions.com/evento/teste/', venue:'Praça do Município, Maia'};
    const existing=toMinimalScrapedEvent(cab);
    const db={event:{findUnique:async()=>existing,update:async({data})=>({...existing,...data})}};
    const same=(await saveOrMergeEvent(db,race)).event;
    assert.equal(same.distrito,cab.venue);
    assert.equal(publicVenue(same).name,'Praça do Município');
    for (const change of [{details:'Porto, Portugal'},{date:'13 JAN 2027',sortDate:'2027-01-13'}]) {
        assert.notEqual((await saveOrMergeEvent(db,{...race,...change})).event.distrito,cab.venue);
    }
    assert.notEqual((await saveOrMergeEvent(db,{...cab,venue:null})).event.distrito,cab.venue);
});

test('a more precise venue does not reintroduce a duplicate Saturday for a verified Sunday race',()=>{
    const weekend={...race,source:'Cabreira, Stop and Go',link:'https://stopandgo.net/events/grandfondo-medio-tejo-2027',
        title:'Granfondo Médio Tejo 2027',date:'22 MAI 2027 a 23 MAI 2027',sortDate:'2027-05-22',
        tag:'Granfondo',distrito:'Largo da Várzea Grande, Tomar',regiao:'Tomar, Portugal'};
    assert.equal(withRaceDay(toPublicEvent(weekend)).date,'23 MAI 2027');
    assert.equal(withRaceDay(toPublicEvent({...weekend,distrito:'Praça do Município, Maia'})).date,weekend.date);
});

test('published venue parsing preserves all locality components and does not invent a street',()=>{
    const largo=publicVenue({...apedalar,distrito:'Largo da Liberdade, Branca, Coruche , Santarém'});
    assert.equal(largo.address.streetAddress,'Largo da Liberdade');
    assert.equal(largo.address.addressLocality,'Branca, Coruche');
    for (const venue of ['Quartel dos Bombeiros Voluntários','Junta de Freguesia','Sociedade Filarmónica de Abrigada','Expotorres']) {
        const place=publicVenue({...apedalar,distrito:venue+', Tavira, Faro'});
        assert.equal(place.name,venue);
        assert.equal(place.address.streetAddress,undefined);
    }
    assert.equal(publicVenue({...fpc,distrito:'Abrantes (Parque Urbano de S. Lourenço)'}).address.addressLocality,'Abrantes');
    assert.equal(publicVenue({...fpc,distrito:'Centro Desportivo Nacional do Jamor, Cruz Quebrada'}).address.addressRegion,undefined);
});
test('generic places, unrelated address roles and unconfirmed locations do not qualify',()=>{
    for (const distrito of ['Vila Chã, Fornos de Algodres, Guarda','Praça por confirmar, Branca, Coruche, Santarém',
        'Car Anadia','Parque da Cidade','Secretariado, Rua do Parque, Maia, Portugal',
        'Parque do Rio, Maia, localização a definir','Parque A / Parque B, Tavira, Faro',
        'Parque da Cidade, email@example.org, Faro','Parque da Cidade, 910000000, Faro',
        'Centro Desportivo, Freguesia A e Freguesia B, Faro','Rua A, Rua B, Rua C, Faro']) {
        assert.equal(publicVenue({...apedalar,distrito}),null,distrito);
    }
    assert.equal(publicVenue({...fpc,distrito:'Sangalhos, Anadia'}),null);
    assert.equal(publicVenue({...fpc,distrito:'CAR Anadia / Velódromo Nacional'}),null);
});
test('each importer can refine the displayed place without replacing the matching locality',()=>{
    for(const source of [race,apedalar,{...race,source:'Cabreira',link:'https://cabreirasolutions.com/evento/teste/'},
        {...race,source:'Recorde Pessoal',link:'https://www.recordepessoal.pt/evento/teste'}]){
        const venue=structuredVenue(markup({'@graph':[meta]}),source);
        assert.equal(venue,'Pavilhão Municipal, Rua do Parque, Maia, Portugal');
        const record=toMinimalScrapedEvent({...source,venue});
        assert.equal(record.details,'Maia, Portugal');
        assert.equal(record.distrito,venue);
        const entity=eventPageStructuredData(toPublicEvent(record)).mainEntity;
        assert.equal(entity.location.name,meta.location.name);
        assert.equal(entity.location.address.streetAddress,'Rua do Parque');
        assert.equal(entity.location.address.addressLocality,'Maia');
    }
});
test('structured locations require one exact event, date, place and physical attendance',()=>{
    for(const data of [[meta,meta],{...meta,'@type':'Organization'},{...meta,name:'Outra prova'},
        {...meta,startDate:'2028-01-12'}, {...meta,endDate:'2027-01-13'},
        {...meta,eventStatus:'https://schema.org/EventCancelled'}, {...meta,eventAttendanceMode:'OnlineEventAttendanceMode'},
        {...meta,location:[meta.location]}, {...meta,location:{...meta.location,name:race.title}},
        ...[{addressCountry:'ES'},{addressLocality:'Faro'},{streetAddress:'A definir'},{streetAddress:'Contacto 910000000'}]
            .map(change=>({...meta,location:{...meta.location,address:{...meta.location.address,...change}}}))]){
        assert.equal(structuredVenue(markup(data),race),null);
    }
    assert.equal(structuredVenue(load('<script type="application/ld+json">{bad}</script>'),race),null);
    assert.equal(structuredVenue(markup(meta),{...race,details:'Parque da Cidade, Maia'}),null);
});
test('coverage reports distinguish future events, street addresses and archive entries',()=>{
    const rows=[{...apedalar,id:'a',distrito:'Praça da República, Tavira, Faro'},
        {...fpc,id:'b',date:'10 JAN 2025',sortDate:'2025-01-10',distrito:'Centro Desportivo do Jamor, Cruz Quebrada'},
        {...race,id:'c',date:'15 JAN 2027',sortDate:'2027-01-15',distrito:'Maia, Portugal'}];
    const stats=venueCoverage(rows,'2026-12-24');
    assert.deepEqual(stats.all,{total:3,marked:2,withStreet:1,missingDay:0,missingPlace:0,other:1,fpc:1,references:0,checkedLinks:0});
    assert.equal(stats.upcoming.marked,1);
    assert.equal(stats.upcoming.total,2);
});
