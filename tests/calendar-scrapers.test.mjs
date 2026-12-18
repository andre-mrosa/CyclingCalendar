import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureModule } from './fixtureModule.mjs';
const { parseFPCCalendar, fetchFPCCalendar } = await fixtureModule('../app/lib/scrapers/fpc.js');
const { deepScrapeCabreira, isCabreiraCyclingEvent } = await fixtureModule('../app/lib/scrapers/cabreira.js');
const { scrapeStopAndGo } = await fixtureModule('../app/lib/scrapers/stopandgo.js', { '../db.js': { prisma: {} }, '../logger.js': { logInfo: async () => {}, logError: async () => {} } });
import { readStopAndGoHeader } from '../app/lib/scrapers/stopandgoParser.js';
import { getAmbito } from '../app/lib/scrapers/utils.js';
import { getEventDiscipline, getEventRaceType, getEventRaceTypes, getEventDisciplineFamilies, isStageRace } from '../app/utils/eventClassifier.js';
import { mergeEventRecords, toMinimalScrapedEvent } from '../app/lib/merging/eventMerger.js';
import { isSameEvent } from '../app/lib/merging/eventMatcher.js';
import { mergeEvents } from '../app/utils/mergeEvents.js';
import { filterEvents } from '../app/utils/filterEvents.js';

const fpcRow = (title, start, end = start, category = 'CN') => `<tr><th>${start}</th><th>${end}</th><td>${title}</td><td>Fundão</td><td>${category}</td><td>FPC</td><td></td></tr>`;
const fpcPage = (rows, year = '2026', from = '01') => `<form><select name="epoca_site"><option selected>${year}</option></select><select name="mes_de_new"><option selected>${from}</option></select><select name="mes_ate_new"><option selected>12</option></select></form><table class="dc_table_s12"><tbody>${rows}</tbody></table>`;
const sgPage = ({ title = 'Prova', modality = 'BTT', dates = '5 set 2026' } = {}) => `<nav><a>BTT</a><a>Gravel</a></nav><section><div><h1>${title}</h1><div>Maia, Portugal</div><div>${dates}</div><div>${modality}</div></div></section><aside>Campeonato Nacional de Gravel <span>20 set 2026</span></aside>`;
const url = 'https://stopandgo.net/events/prova-2026';

test('FPC classifications from the class column survive the complete parse/storage boundary', () => {
    for (const [category, scope, categories] of [['TP','Taça de Portugal',[]], ['CN','Campeonato Nacional',[]], ['1.17',null,['Sub-17 (Cadetes)']]]) {
        const [parsed] = parseFPCCalendar(fpcPage(fpcRow('Prova oficial', '14-02-2026', undefined, category)), 2026);
        const saved = toMinimalScrapedEvent(parsed);
        if (scope) assert.equal(saved.ambito, scope);
        if (categories.length) assert.deepEqual(JSON.parse(saved.escaloes), categories);
        assert.equal(saved.details,'Fundão');
    }
});

test('Cabreira excludes running events while retaining cycling and mixed cycling events', () => {
    assert.equal(isCabreiraCyclingEvent('São Silvestre do Algarve'), false);
    assert.equal(isCabreiraCyclingEvent('São Silvestre do Oeste'), false);
    assert.equal(isCabreiraCyclingEvent('Trail running da serra'), false);
    assert.equal(isCabreiraCyclingEvent('BTT e caminhada'), true);
    assert.equal(isCabreiraCyclingEvent('Racenature E Bike'), true);
    assert.equal(isCabreiraCyclingEvent('Vila do Conde Peneda Gerês Extreme'), true);
});

test('Cabreira reads the published event name instead of deriving it from a duplicated URL slug', async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response('<h1>GRANFONDO MÉDIO TEJO</h1><p>Inscrições em breve</p>'));
    const result = await deepScrapeCabreira('https://cabreirasolutions.com/evento/granfondo-medio-tejo-2/');
    assert.equal(result.title, 'GRANFONDO MÉDIO TEJO');
});

test('FPC submits the hidden marker and all twelve months, including next season', async t => {
    t.mock.method(globalThis, 'fetch', async (_url, options) => {
        const form = new URLSearchParams(options.body);
        assert.equal(form.get('epoca_site2'), '2027');
        assert.equal(form.get('epoca_site'), '2027');
        assert.equal(form.get('mes_de_new'), '01');
        assert.equal(form.get('mes_ate_new'), '12');
        return new Response(fpcPage(fpcRow('Campeonato Nacional XCO', '10-01-2027'), '2027'));
    });
    const events = await fetchFPCCalendar(2027);
    assert.equal(events[0].sortDate.toISOString(), '2027-01-10T00:00:00.000Z');
});

test('FPC rejects the silent current-month fallback and wrong seasons', () => {
    assert.throws(() => parseFPCCalendar(fpcPage('', '2026', '08'), 2026), /calendário parcial/);
    assert.throws(() => parseFPCCalendar(fpcPage('', '2026'), 2027), /calendário parcial/);
    assert.throws(() => parseFPCCalendar(fpcPage(fpcRow('CN XCO', '10-01-2025')), 2026), /Época incorreta/);
});

test('FPC discipline views only fill exact, unambiguous rows and never replace explicit sports', async t => {
    const rows=['Grande Desafio','Prova da Serra','Encontro geral','Encontro BTT'].map(name=>fpcRow(name,'14-02-2026',undefined,''));
    t.mock.method(globalThis,'fetch',async (_url,options)=>{
        const code = new URLSearchParams(options.body).get('vertente_new');
        const indices=code==='E'?[0,2,3]:code==='B'?[1,2]:[0,1,2,3];
        const selector='<select name="vertente_new"><option selected value=""></option><option selected value="'+code+'"></option></select>';
        return new Response(selector+fpcPage(indices.map(i=>rows[i]).join('')));
    });
    const events=await fetchFPCCalendar(2026);
    assert.deepEqual(events.map(e=>toMinimalScrapedEvent(e).tag),['Estrada','BTT',undefined,'BTT']);
    assert.throws(()=>parseFPCCalendar(fpcPage(rows[0]),2026,{discipline:'E'}),/vertente/);
});

test('An unpublished future season is empty only with its confirmed complete form', () => {
    const year = new Date().getFullYear() + 1;
    const html = fpcPage('', String(year)).replace('<table class="dc_table_s12"><tbody></tbody></table>', '<select name="classeprova_prova_new"><option value="">Escolha</option></select></html>');
    assert.deepEqual(parseFPCCalendar(html, year), []);
    assert.throws(() => parseFPCCalendar(html.replace('</html>', ''), year), /Tabela/);
});

test('FPC email-shaped and unsafe links never hide an otherwise valid race page', () => {
    for (const href of ['http://geral@acrseixo.com','mailto:geral@acrseixo.com','javascript:alert(1)','https://user:password@example.com/event']) {
        const row=fpcRow('XVII Passeio Cicloturístico ACR Seixo','09-08-2026').replace('</td></tr>',`<a href="${href}">Contacto</a></td></tr>`);
        const [event]=parseFPCCalendar(fpcPage(row),2026);
        assert.equal(event.link,'https://www.fpciclismo.pt/calendario');
    }
    const row=fpcRow('Passeio Seixo','09-08-2026').replace('</td></tr>','<a href="http://geral@acrseixo.com">Email</a><a href="https://www.fpciclismo.pt/pagina/passeio-seixo">Prova</a></td></tr>');
    assert.equal(parseFPCCalendar(fpcPage(row),2026)[0].link,'https://www.fpciclismo.pt/pagina/passeio-seixo');
});

test('FPC parser keeps minimal facts and structured classifications without imported creative content', () => {
    const events = parseFPCCalendar(fpcPage([
        fpcRow('Campeonatos Nacionais Pista', '23-01-2026', '25-01-2026', 'Pista CN'),
        fpcRow('Campeonato Nacional XCE', '26-06-2026', undefined, 'BTT XCE'),
        fpcRow('Campeonato Nacional XCC', '18-07-2026', undefined, 'BTT XCC'),
        fpcRow('Campeonatos Nacionais - CRI', '31-07-2026'),
        fpcRow('Campeonatos Nacionais - Fundo', '31-07-2026', '02-08-2026'),
        fpcRow('Evento Gravel para todos', '20-09-2026', undefined, 'CPT - Prova Aberta'),
        fpcRow('Campeonato Nacional XCC', '18-07-2026', undefined, 'BTT XCC')
    ].join('')), 2026);
    assert.equal(events.length, 6);
    assert.deepEqual(Object.keys(events[0]).sort(), ['ambito','tag','escaloes','publishedCategories','date', 'details', 'distrito', 'id', 'link', 'regiao', 'sortDate', 'source', 'title'].sort());
    assert.equal(events[1].details, 'Fundão');
    assert.equal(events[1].source, 'FPC');
    assert.ok(events.every(event => !('description' in event) && !('image' in event)));
    assert.equal(events[0].tag, 'Pista');
    assert.equal(events[0].ambito, 'Campeonato Nacional');
    assert.equal(events[4].sortDate.toISOString(), '2026-07-31T00:00:00.000Z');
    assert.match(events[4].date, /31 JUL 2026 a 02 AGO 2026/);
});

test('Stop and Go rejects conflicting years and series-wide date spans as individual race dates',()=>{
    assert.equal(readStopAndGoHeader(sgPage({dates:'17 jul 2027 18 jul 2028'})).sortDate,null);
    assert.equal(readStopAndGoHeader(sgPage({dates:'22 mar 2026 5 jul 2026'})).sortDate,null);
});

test('Only FPC title/class establishes national status, never promotional descriptions', () => {
    assert.equal(getAmbito('Gravel Para Todos', 'Coruche | CPT - Prova Aberta', '', 'Cabreira, FPC'), 'Prova Aberta');
    assert.notEqual(getAmbito('Gravel Para Todos', 'No fim de semana do Campeonato Nacional de Gravel'), 'Campeonato Nacional');
    assert.equal(getAmbito('Prova oficial', 'CN', '', 'FPC'), 'Campeonato Nacional');
    assert.notEqual(getAmbito('Campeonato Nacional XCO', '', '', 'Stop and Go'), 'Campeonato Nacional');
    const open = { title: 'Gravel Para Todos', source: 'Cabreira, FPC', details: 'Coruche | CPT - Prova Aberta', ambito: 'Campeonato Nacional', description: 'Campeonato Nacional de Gravel' };
    assert.equal(mergeEventRecords(open, open).ambito, 'Prova Aberta');
    assert.equal(filterEvents([open], { selectedAmbito: 'Campeonato Nacional' }).length, 0);
});

test('Championships remain distinct in database matching and client-side merging', () => {
    const official = (id, title) => ({ id, title, date: '26 JUN 2026', sortDate: new Date('2026-06-26'), source: 'FPC', ambito: 'Campeonato Nacional' });
    const events = [official('fpc-cri', 'Campeonatos Nacionais - CRI'), official('fpc-fundo', 'Campeonatos Nacionais - Fundo'), official('fpc-xce', 'Campeonato Nacional XCE')];
    assert.equal(mergeEvents(events).length, 3);
    assert.equal(isSameEvent({ ...events[0], id: 'sg-cri', source: 'Stop and Go, FPC' }, events[1]), false);
    assert.equal(isSameEvent(events[0], { ...events[1], id: 'sg-fundo', source: 'Stop and Go' }), false);
    assert.equal(isSameEvent(official('fpc-gravel', 'Campeonato Nacional Gravel'), { ...events[0], id: 'open', title: 'Gravel Para Todos', source: 'Cabreira' }), false);
});

test('Quarantined events cannot absorb newly imported cycling events', () => {
    const event = { id: 'old', title: 'GF Bragança', sortDate: new Date('2026-07-12'), source: 'Quarentena' };
    assert.equal(isSameEvent(event, { ...event, id: 'new', source: 'FPC' }), false);
    assert.equal(isSameEvent(event, { ...event, source: 'Stop and Go' }), false);
});

test('Stop and Go reads modality from the event header, ignoring navigation and recommendations', () => {
    for (const modality of ['Trail', 'Urban Trail', 'Atletismo', 'TT', 'SkyRunning', 'Triathlon', 'Natação', 'Caminhada']) {
        assert.equal(readStopAndGoHeader(sgPage({ title: 'Desafio Bike', modality })).cycling, false, modality);
    }
    assert.equal(readStopAndGoHeader(sgPage({ modality: '' })).cycling, false);
    for (const modality of ['BTT', 'Ciclismo', 'Cycling', 'Gravel', 'Downhill MTB', 'Trail/BTT']) {
        const header = readStopAndGoHeader(sgPage({ title: 'Trilhos da Serra', modality }));
        assert.equal(header.cycling, true, modality);
        assert.equal(header.location, 'Maia, Portugal');
        assert.equal(header.title, 'Trilhos da Serra');
    }
});
test('Stop and Go preserves exact header years and ranges instead of inventing current dates', () => {
    const historical = sgPage({ dates: '<div>24 <span>mar 2017</span></div><div>30 <span>mar 2017</span></div>' });
    assert.equal(readStopAndGoHeader(historical).year, '2017');
    assert.equal(readStopAndGoHeader(historical).date, '24 MAR 2017 a 30 MAR 2017');
    assert.equal(readStopAndGoHeader(sgPage({ dates: '' })).sortDate, null);
    const header = readStopAndGoHeader(sgPage({ dates: '<div>31 <span>jul 2026</span></div><div>2 <span>ago 2026</span></div>' }));
    assert.equal(header.sortDate.toISOString(), '2026-07-31T00:00:00.000Z');
    assert.equal(header.date, '31 JUL 2026 a 02 AGO 2026');
});

test('Discipline comes from the official class when the title is generic', () => {
    const officialClasses = new Map([
        ['BTT XCO', 'BTT XCO'],
        ['BTT XCM', 'BTT XCM / Maratona'],
        ['BTT XCE', 'BTT XCE'],
        ['BTT XCC', 'BTT XCC'],
        ['BTT XCR', 'BTT XCR'],
        ['BTT DHI', 'BTT DHI / DHU'],
        ['Pista', 'Pista'],
        ['Paraciclismo', 'Paraciclismo']
    ]);
    for (const [officialClass, expectedType] of officialClasses) {
        assert.equal(getEventDiscipline('Campeonato Nacional', officialClass), expectedType);
    }
});

test('Race type filter distinguishes MTB and road specialities', () => {
    const events = [
        { title: 'Campeonato Nacional XCO', details: 'BTT XCO' },
        { title: 'Maratona BTT da Serra', details: 'BTT' },
        { title: 'Campeonatos Nacionais - CRI', details: 'Estrada' },
        { title: 'Campeonatos Nacionais - Fundo', details: 'Estrada' },
        { title: 'Circuito da Malveira', details: 'Estrada' }
    ];
    assert.deepEqual(events.map(getEventRaceType), [
        'BTT XCO', 'BTT XCM / Maratona', 'Estrada CRI / ITT', 'Estrada Fundo', 'Estrada Circuito'
    ]);
    assert.deepEqual(
        filterEvents(events, { selectedTags: ['Estrada CRI / ITT'] }).map(event => event.title),
        ['Campeonatos Nacionais - CRI']
    );
    assert.equal(getEventRaceType('Circuito Nacional de Gravel'), 'Gravel');
    assert.equal(getEventRaceType('Granfondo da Serra', 'CPT / Lazer'), 'Granfondo');
    assert.equal(getEventRaceType({ title: '2H Resistência BTT', details: 'CPT - Prova Aberta', tag: 'BTT' }), 'BTT');
    assert.equal(getEventRaceType({ title: 'Prova aberta local', details: 'CPT - Prova Aberta', tag: 'Estrada' }), 'Estrada');
    assert.equal(getEventRaceType({ title: 'Passeio local', details: 'Evento não competitivo', tag: 'Passeio / Lazer' }), 'Passeio / Lazer');
    assert.equal(getEventRaceType({ title: 'Volta ao Concelho', tag: 'Estrada', description: 'Percurso disputado em circuito urbano.' }), 'Estrada');
    assert.equal(getEventRaceType({ title: 'Racenature', tag: 'Estrada', description: 'Competição BTT por etapas.' }), 'BTT');
    assert.deepEqual(getEventRaceTypes('Campeonato Nacional XCO / XCC'), ['BTT XCO', 'BTT XCC']);
    assert.deepEqual(getEventDisciplineFamilies('Campeonato Nacional XCO / XCC'), ['BTT']);
    assert.deepEqual(
        getEventRaceTypes({ title: 'Taça de Portugal Pista - Master e Paraciclismo', tag: 'Paraciclismo' }),
        ['Pista', 'Paraciclismo']
    );
    assert.deepEqual(
        getEventDisciplineFamilies({ title: 'Taça de Portugal Pista - Master e Paraciclismo', tag: 'Paraciclismo' }),
        ['Pista', 'Paraciclismo']
    );
    assert.equal(filterEvents(events, { selectedDisciplines: ['BTT'], selectedTags: [] }).length, 2);
    assert.equal(filterEvents(events, { selectedDisciplines: ['Estrada'], selectedTags: [] }).length, 3);
    assert.deepEqual(
        filterEvents(events, { selectedDisciplines: ['BTT'], selectedTags: ['BTT XCO'] }).map(event => event.title),
        ['Campeonato Nacional XCO']
    );
    assert.equal(filterEvents(events, {
        selectedDisciplines: ['BTT', 'Estrada'],
        selectedTags: ['BTT XCO']
    }).length, 4);
});

test('A national championship weekend is not a stage race', () => {
    assert.equal(isStageRace({ title: 'Campeonatos Nacionais - Fundo', date: '26 JUN 2026 a 28 JUN 2026' }), false);
    assert.equal(isStageRace({ title: 'Volta a Portugal', date: '01 AGO 2026 a 10 AGO 2026' }), true);
});

test('Stop and Go rate limiting is reported, never treated as an empty valid event', async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response('Too many requests', { status: 429 }));
    await assert.rejects(() => scrapeStopAndGo(), /HTTP 429/);
});
