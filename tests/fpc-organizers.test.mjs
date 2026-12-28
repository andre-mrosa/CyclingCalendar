import test from 'node:test';
import assert from 'node:assert/strict';
import {federationPlan,organizerPages,roadbook,startConfirmed} from '../maintenance/fpc-organizers.mjs';
import {collectPrimaryFacts} from '../maintenance/primary-facts.mjs';
import {confirmedStart,startSources} from '../app/lib/federationMatch.js';
import {toPublicEvent} from '../app/lib/publicEvent.js';
import {eventPageStructuredData} from '../app/lib/seo.js';

const now=new Date('2026-12-28T15:00:00Z');
const elvas={id:'fpc-new',source:'FPC',tag:'Gravel',title:'114 Gravel Race',distrito:'Elvas',regiao:'Elvas',
    date:'07 MAR 2027',sortDate:'2027-03-07',link:'https://www.fpciclismo.pt/calendario',updatedAt:now};
const fig={...elvas,id:'fpc-road',title:'Figueira Champions Classic',tag:'Estrada',distrito:'Figueira da Foz',
    date:'13 FEV 2027',sortDate:'2027-02-13'};
const rule='<title>Regulamento 2027 · 114 Gravel Race</title><p>Partida em Elvas (Portugal) e meta em Badajoz (Espanha)</p>'+
    '<h2>Programa oficial 2027</h2><p>Domingo, 7 de março · dia de prova: 09:00 (PT) partida oficial do Museu Militar de Elvas · chegada a Badajoz.</p>';
const programme='<title>Programa 5–7 março 2027 · 114 Gravel Race</title><p>Domingo 7 de março 2027 Dia de corrida · partida em Elvas (PT) · Acesso ao Museu Militar · 09:00–09:30 · Partida UGWS – 114 Gravel Race</p>';
function simulate(rows,{rules=rule,program=programme,robots='User-agent: *\nAllow: /',count=1}={}){
    const urls=[],writes=[];
    const db={event:{findMany:async()=>rows,updateMany:async({where,data})=>{
        assert.equal(where.updatedAt,now); writes.push(data.raceFacts);return {count};
    }}};
    const read=async(url,options)=>{
        assert.equal(options.redirects,0);
        urls.push(url);
        const policy=url.endsWith('/robots.txt');
        return {contentType:policy?'text/plain':'text/html',
            buffer:Buffer.from(policy?robots:url===startSources.gravel114.programme?program:rules)};
    };
    return {urls,writes,run:options=>collectPrimaryFacts(db,{read,now,wait:async()=>{},...options})};
}

test('join by exact edition, discipline and locality, independent of the FPC identifier',()=>{
    const match=rows=>federationPlan(rows,organizerPages,'2026-12-28').matches.get('gravel114')?.eventId;
    assert.equal(match([elvas]),elvas.id);
    assert.equal(match([elvas,{...elvas,id:'copy'}]),undefined);
    for(const change of [{source:'Quarentena, FPC'},{source:'Fake FPC'},{tag:'BTT'},{distrito:'Badajoz'},
        {title:'114 Gravel Race 2026'},{title:'114 Gravel Race Júnior'},{date:'06 MAR 2027'},
        {date:'07 MAR 2027 a 08 MAR 2027'},{sortDate:'2027-03-06'}]){
        assert.equal(match([{...elvas,...change}]),undefined,JSON.stringify(change));
    }
});

test('a replaced ID may rebind only if the previous row disappeared and one edition still matches',()=>{
    const sources=[{...organizerPages.find(s=>s.parser==='gravel114'),eventId:'previous'}];
    const match=rows=>federationPlan(rows,sources,'2026-12-28').matches.get('gravel114')?.eventId;
    assert.equal(match([elvas]),elvas.id);
    assert.equal(match([elvas,{...elvas,id:'previous',distrito:'Porto'}]),undefined);
    assert.equal(match([elvas,{...elvas,id:'other'}]),undefined);
});

test('both official pages can confirm a start without importing provisional routes or overwriting the FPC row',async()=>{
    const s=simulate([{...elvas,link:'https://unreviewed.invalid/' }],{rules:rule+
        '<p>Ambos os percursos são provisórios e poderão sofrer ajustes até à publicação do track oficial definitivo. 100 km 50 €</p>'});
    const result=await s.run();
    assert.equal(result.fpc.starts,1);
    assert.deepEqual(s.urls,['https://114gravelrace.com/robots.txt',startSources.gravel114.programme,startSources.gravel114.url]);
    const [facts]=s.writes;
    assert.deepEqual(facts.routes,[]);assert.deepEqual(facts.fees,[]);
    assert.doesNotMatch(JSON.stringify(facts),/100 km|50 €|Museu|<p>/);
    const start=confirmedStart(elvas,facts,'2026-12-29');
    assert.equal(start.location,'Museu Militar de Elvas, Elvas');
    assert.equal(eventPageStructuredData({...elvas,distrito:start.location}).mainEntity.location.name,'Museu Militar de Elvas');
    assert.equal(confirmedStart(elvas,facts,'2027-01-09'),null);
    assert.equal(confirmedStart(elvas,{...facts,secondUrl:null},'2026-12-29'),null);
    assert.equal(toPublicEvent({...elvas,distrito:'Porto',raceFacts:facts}).startSource,undefined);
});

test('ambiguous matches, protected data and already checked races do not cause any request',async()=>{
    for(const rows of [[elvas,{...elvas,id:'duplicate'}],[{...elvas,raceFacts:{origin:'organizer'}}],
        [{...elvas,raceFacts:{origin:'primary',checkedAt:now.toISOString()}}],[{...elvas,raceFacts:{origin:'feed'}}]]){
        const s=simulate(rows);await s.run();
        assert.equal(s.urls.length,0);assert.equal(s.writes.length,0);
    }
});

test('respect robots, document restrictions, cancellation, contradictory dates and departure roles',async()=>{
    for(const options of [{robots:'User-agent: *\nDisallow: /pt/'},{rules:'<meta name="robots" content="noindex">'+rule},
        {rules:rule+' prova cancelada'},{program:programme+' horário provisório'},
        {program:programme.replace('7 de março','6 de março')},{rules:rule.replace('partida oficial','secretariado')},
        {rules:rule+' partida oficial do Parque'},{program:programme.replace('Museu Militar','Museu Nacional')}]){
        const s=simulate([elvas],options);await s.run();assert.equal(s.writes.length,0);
        if(options.robots)assert.equal(s.urls.length,1);
    }
    const s=simulate([elvas],{count:0});
    assert.equal((await s.run()).updated,0);
    const preview=simulate([elvas]);assert.equal((await preview.run({preview:true})).confirmed,1);
    assert.equal(preview.writes.length,0);
});

test('real and symbolic starts are distinct, and the published distance must agree at the finish',()=>{
    const title='Roadbook 2027 | Figueira Champions Classic';
    const text='Clássica Figueira Champions Classic 13 Fevereiro 2027 Distância 198,7 KM 198,7 KM - Sábado - 13 Fevereiro 2027';
    const table=[['','','','','» Km','','Km »'],['','','Partida Simbólica'],['','','Partida Real / Km 0: teste','','','','198,7'],
        ['','','Meta FINAL','','198,7','','0,0']];
    const page={title,text,tables:[table]};
    assert.deepEqual(roadbook(page,fig.sortDate),{routes:[{km:198.7}]});
    for(const change of [{title:title.replace('2027','2026')},{text:text.replace('13 Fevereiro','14 Fevereiro')},
        {text:text.replace('198,7','190')},{tables:[table.slice(0,3)]},{tables:[[...table,table[2]]]}]){
        assert.equal(roadbook({...page,...change},fig.sortDate),null);
    }
    assert.equal(roadbook(page,'2026-02-13'),null);
});

test('Viana requires the named start in the dated regulation, never the finish alone',()=>{
    const text='Viana Granfondo 2027 terá início às 9h de domingo 14 de março, em Viana do Castelo (Av. de Figueiredo - Praia Norte), acabando na mesma localidade';
    assert.equal(startConfirmed('viana',{text}),true);
    assert.equal(startConfirmed('viana',{text:text.replace('início','chegada')}),false);
    assert.equal(startConfirmed('viana',{text:text.replace('2027','2026')}),false);
});

test('a fresh notice removes our previous confirmation, but a denied request cannot rewrite it',async()=>{
    const row={...elvas,raceFacts:{origin:'primary',checkedAt:'2026-12-15T00:00:00Z',federationKey:'gravel114'}};
    const denied=simulate([row],{robots:'User-agent: *\nDisallow: /'});
    await denied.run();assert.equal(denied.writes.length,0);
    const postponed=simulate([row],{rules:rule+' prova adiada'});
    await postponed.run();assert.equal(postponed.writes[0].origin,'withheld');
});
