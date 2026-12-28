import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {accessPolicy,primarySources,collectPrimaryFacts} from '../maintenance/primary-facts.mjs';
import {primaryPage,parsers} from '../maintenance/primary-parsers.mjs';
import {toPublicEvent} from '../app/lib/publicEvent.js';
import {activeFacts,projectRaceFacts,matchesRaceLimits} from '../app/utils/raceFacts.js';

const now=new Date('2026-12-22T11:00:00Z');
const source=name=>primarySources.find(s=>s.parser===name);
const identity={
    summer:{title:'Trans Madeira Summer 2027',distrito:'Madeira'},
    autumn:{title:'Trans Madeira Autumn 2027',distrito:'Madeira'},
    viana:{title:'Viana Granfondo by KTM 2027',distrito:'Viana do Castelo, Portugal',tag:'Granfondo'},
    masseiras:{title:'Raid das Masseiras 2027',distrito:'Póvoa de Varzim, Portugal',tag:'BTT'}
};
const event=(name,date)=>({id:source(name).eventId,title:name,source:'FPC',sortDate:source(name).day,date,updatedAt:now,...identity[name]});
const capelas={...event('maceira','10 JAN 2027'),source:'Recorde Pessoal',link:source('maceira').url};
const entry='<title>IX Rota das Capelas - Maceira</title>IX Rota das Capelas - Maceira realiza-se no dia 10 de Janeiro de 2027. +/- 30km Valores: <ul><li>BTT 9€</li><li>Caminhada 5€</li><li>Almoço 7€</li></ul>';
const trans='<title>Trans Madeira</title>Two events lined up for 2027! Summer edition (24th to 29th May 2027) Autumn edition (27th September to 2nd October 2027) ahead of you 250km of riding in a 250km route, divided into 6 days. Daily average 1150m ascent. Package value 2300 €';
const allowedPath=(robots,path)=>accessPolicy(robots,path).allowed;
test('Host is only a hint, never a target or override of crawler restrictions',()=>{
    const r='User-agent: *\nAllow: /\nHost: https://bikeservice.pt\nSitemap: https://bikeservice.pt/sitemap.xml';
    assert.equal(allowedPath(r,'/event/foo/'),true);
    assert.equal(allowedPath(r+'\nDisallow: /event','/event/foo/'),false);
    assert.equal(allowedPath(r+'\nHost: https://invalid.example/path','/'),false);
    assert.equal(allowedPath(r+'\nUnknown-Policy: anything','/'),false);
    assert.equal(allowedPath('Host: bikeservice.pt','/'),false);
});
test('a contingency does not mask a real postponement',()=>{
    const page='caso o passeio (prova aberta) seja adiado ou cancelado por motivos de força maior';
    assert.ok(primaryPage(page));
    const hypothetical='caso se verifiquem estas condições a prova é cancelada ou reagendada por decisão da organização';
    assert.ok(primaryPage(page+' '+hypothetical));
    assert.equal(primaryPage(hypothetical+'. A prova foi cancelada.'),null);
    assert.equal(primaryPage(page+' Evento adiado'),null);
    assert.equal(primaryPage('O evento foi cancelado em virtude de causas naturais'),null);
});
test('two explicitly labelled fees, dated to the same edition, never advertise a conditional minimum',()=>{
    const text='Gerês Granfondo terá início às 09 horas de domingo 6 de junho de 2027. terá uma distância de 130km na versão Granfondo. Haverá também duas distâncias mais curtas, uma denominada Mediofondo, com a extensão de 100km e o Minifondo, com 60km. Minifondo, Mediofondo e Granfondo| até as 18h00 de 4 de Junho: 44€ - Atletas Federados na Federação Portuguesa de Ciclismo 49€ - Atletas NÃO Federados na Federação Portuguesa de Ciclismo. As inscrições encerram quando atingidas as 1500 ou dia 4 de junho de 2027 às 18h00.';
    const read=(value,day='2026-12-22')=>parsers.geres({text:value},null,day);
    const result=read(text);
    const {day,url}=source('geres');
    const data={...result,day,version:1,validThrough:day,origin:'primary',checkedAt:now.toISOString()};
    const raceFacts=projectRaceFacts(data,day,url);
    assert.deepEqual(raceFacts.quote,{cents:4900,fpcCents:4400,time:'18:00',until:'2027-06-04'});
    assert.equal(matchesRaceLimits({raceFacts},{maxEuro:45},'2026-12-23'),false);
    assert.equal(projectRaceFacts({...data,quote:{...data.quote,fpcCents:-30}},day,url),null);
    assert.equal(read(text.replace('dia 4','dia 5')).quote,undefined);
    assert.equal(read(text+' Para não federados o custo é de 52 euros').quote,undefined);
    assert.equal(read(text,'2027-06-04').quote,undefined);
    assert.equal(read(text.replace('junho de 2027','junho de 2026')),null);
    assert.equal(parsers.ourem({text}),null);
    assert.equal(parsers.eurobec({text}),null);
});
test('ACDL phases use the minimum per row and never publish approximate elevation',()=>{
    const page={title:'Regulamento Oficial 2027 | Desafio ACDL',text:'17 e 18 de julho de 2027. Abrem às 12:00H do dia 03 de setembro de 2026. Altimetrias aproximadas',tables:[
        [['Fase','100 Km','200 Km','400 Km'],['Até 31/12/2026 · 23:59H','20,00 €','30,00 €','35,00 €'],
            ['Até 01/04/2027 · 23:59H','25,00 €','35,00 €','40,00 €'],['Até 11/07/2027 · 23:59H','30,00 €','40,00 €','45,00 €']]]};
    const data=parsers.acdl(page);
    assert.equal(data.routes,undefined);
    assert.deepEqual(data.fees[1],{from:'2027-01-01',until:'2027-04-01',cents:2500});
    page.tables[0][1][1]='20,00 €*';
    assert.equal(parsers.acdl(page),null);
});
test('UMPK keeps miles out and requires a separate match in the timetable',()=>{
    const page={title:'UMPK 2027',text:'Data 22 Maio 2027 UMPK 120 KM (BTT / Gravel) 22 DE MAIO DE 2027 (SÁBADO) PARTIDA UMPK 120 MILHAS PARTIDA UMPK 120 KM'};
    assert.deepEqual(parsers.umpk(page).routes,[{km:120}]);
    assert.equal(parsers.umpk({...page,text:page.text.replace('PARTIDA UMPK 120 KM','')}),null);
});
test('Serra distances agree with the two published parts, elevation is in metres',()=>{
    const title='Granfondo Serra da Estrela';
    const text=title+' terá lugar no dia 27 de Junho de 2027. Granfondo 132Km (110 km + 22 km) Mediofondo 102 km (80 km + 22 km) Granfondo 4.200m (d+) Mediofondo 2.800 m (d+)';
    assert.deepEqual(parsers.estrela({title,text}).routes,[{km:132,gainM:4200},{km:102,gainM:2800}]);
    assert.equal(parsers.estrela({title,text:text.replace('132','133')}),null);
});
const simple='User-agent: *\nDisallow: /admin/';
function simulation(rows,html){
    const urls=[],saved=[];
    const db={event:{findMany:async()=>rows,updateMany:async({where,data})=>{
        assert.equal(where.updatedAt,now);
        saved.push(data.raceFacts);
        return {count:1};
    }}};
    const options={now,wait:async()=>{},read:async(url,opts)=>{
        assert.equal(opts.redirects,0);
        urls.push(url);
        const rules=url.endsWith('/robots.txt');
        return {buffer:Buffer.from(rules?simple:html),contentType:rules?'text/plain':'text/html'};
    }};
    return {options,urls,saved,run:overrides=>collectPrimaryFacts(db,{...options,...overrides})};
}
test('only approved editions use the weekly GitHub step and no aggregator fallback',async()=>{
    const workflow=await readFile(new URL('../.github/workflows/scraper.yml',import.meta.url),'utf8');
    assert.match(workflow,/!cancelled\(\).*scope == 'facts'.*scope == 'weekly'.*10 1 \* \* 3/);
    assert.match(workflow,/tests\/primary-facts.test.mjs[\s\S]+steps.facts_tests.outcome == 'success'/);
    assert.equal(new Set(primarySources.map(s=>s.eventId)).size,primarySources.length);
    for(const s of primarySources){
        assert.ok(parsers[s.parser]);
        for(const url of [s.url,s.secondUrl].filter(Boolean)){
            assert.match(url,/^https:\/\/(desafioacdl\.pt|granfondoserradaestrela\.com|www\.recordepessoal\.pt|bikeservice\.pt|ucigravelworldseries\.com|ucigranfondoworldseries\.com|trans-madeira\.com)\//);
        }
    }
});
test('refuse unknown rules, bot-specific bans, wildcards, protected or provisional pages',()=>{
    assert.ok(allowedPath(simple,'/race'));
    assert.ok(allowedPath('User\u00ad-agent: *\nDisallow: /wp\u00ad-admin/','/'));
    for(const file of ['','<html>',simple+'\nDisallow: /*',simple+'\nUser-agent: CyclingCalendar\nDisallow: /race',simple+'\nCrawl-delay: 45']){
        assert.equal(allowedPath(file,'/race'),false);
    }
    assert.deepEqual(accessPolicy(simple+'\nCrawl-delay: 15\nUser-agent: OtherBot\nDisallow: /','/race'),{allowed:true,delay:15000});
    assert.match(accessPolicy(simple+'\nUser-agent: OtherBot\nUser-agent: CyclingCalendar\nDisallow: /','/race').reason,/Disallow/);
    assert.ok(!allowedPath(simple+'\nContent-Signal: search=no','/race'));
    assert.equal(primaryPage(entry,'noindex'),null);
    assert.equal(primaryPage('<meta name="robots" content="nosnippet">'+entry),null);
    assert.equal(primaryPage(entry+' Dados provisórios'),null);
});
test('Maceira supplies only the named cycling price, with neither a fake deadline nor an approximate route',async()=>{
    const s=simulation([capelas],entry);
    assert.equal((await s.run()).updated,1);
    const row=toPublicEvent({...capelas,raceFacts:s.saved[0]});
    assert.deepEqual(row.raceFacts.quote,{cents:900});
    assert.deepEqual(row.raceFacts.routes,[]);
    assert.equal(row.raceFacts.origin,'primary');
    assert.ok(matchesRaceLimits(row,{maxEuro:9},'2026-12-24'));
    assert.ok(!matchesRaceLimits(row,{maxEuro:8},'2026-12-24'));
    assert.equal(activeFacts(row,'2027-01-02'),null);
    assert.equal(activeFacts(row,'2026-12-20').fee,null);
    assert.equal(activeFacts({...row,registrationClosesAt:'2026-12-23T09:00:00'},'2026-12-24').fee,null);
    for(const quote of [{cents:-1},{cents:2.5},{cents:5,time:'12:00'},{until:'2027-01-05'},{}]){
        assert.equal(projectRaceFacts({...row.raceFacts,quote},row.raceFacts.day,source('maceira').url),null);
    }
    assert.equal(parsers.maceira(primaryPage(entry+'<li>BTT 6€</li>')),null);
    assert.equal(parsers.maceira(primaryPage(entry.replace('2027','2026'))),null);
});
test('Leiria excludes rounded TT, Ourique pairs each elevation with the matching course',()=>{
    const road='Leiria Region Date Saturday 27.02.2027 - 28.02.2027 Distances 20 - 93 - 146 km City Leiria';
    const items=['146km Granfondo (1478m+)','93km Mediofondo (1000m+)'];
    assert.equal(parsers.leiria({text:road,items}).routes.length,2);
    assert.equal(parsers.leiria({text:road.replace('93','92'),items}),null);
    const gravel={text:'Alentejo Gravel Date Sunday 07.11.2027 Distances 84 - 119 km City Ourique',items:[
        'A 119km course with 1750m of elevation will count as qualifier for A',
        'A shorter 84km variant counts as qualifier for B. Total elevation is 1500m']};
    assert.deepEqual(parsers.ourique(gravel).routes,[{km:84,gainM:1500},{km:119,gainM:1750}]);
    assert.equal(parsers.ourique({...gravel,items:gravel.items.slice(1)}),null);
});
test('Trans Madeira shares one page between two different editions and ignores packages and averages',async()=>{
    const s=simulation([event('summer','24 MAI 2027 a 29 MAI 2027'),event('autumn','27 SET 2027 a 02 OUT 2027')],trans);
    assert.equal((await s.run()).confirmed,2);
    assert.equal(s.urls.length,2);
    assert.equal(parsers.summer(primaryPage(trans.replace('250km','260km'))),null);
    for(const item of s.saved){
        assert.deepEqual(item.routes,[{km:250,kind:'total'}]);
        assert.equal(item.quote,undefined);
    }
});
test('Masseiras needs two matching sources and stops quoting on the cutoff day',()=>{
    const a={text:'Raid das Masseiras 2027 início às 09:30 de 7 fevereiro de 2027. e outra de 35 km e 110 metros de subida acumulada. O custo da inscrição, até dia 5 de fevereiro às 17h00 é de 16€ ou até atingirmos o limite de participantes.'};
    const b={text:'Raid das Masseiras 2027 duas distâncias, de 35 km e 46 km'};
    const result=parsers.masseiras(a,b,'2026-12-22');
    assert.deepEqual(result.routes,[{km:35,gainM:110,kind:'short'}]);
    assert.deepEqual(result.quote,{until:'2027-02-05',time:'17:00',cents:1600});
    assert.equal(parsers.masseiras(a,b,'2027-02-05').quote,undefined);
    assert.equal(parsers.masseiras(a,{text:b.text.replace('35','36')},'2026-12-22'),null);
});
test('Viana keeps conditional fees out, Douro requires agreement across organizer and UCI',()=>{
    const route='terá uma distância de 140km na versão Granfondo. Haverá também duas distâncias mais curtas, uma denominada Mediofondo, com a extensão de 99km, e o Minifondo, com 71km.';
    const info=parsers.viana({text:'Viana Granfondo 2027 terá início às 9h de domingo 14 de março, '+route+' Licenciados 44€'});
    assert.deepEqual(info,{routes:[{km:140},{km:99},{km:71}]});
    const text='Douro Granfondo Date Sunday 02.05.2027 Distances 16 - 99 - 140 km City X TIME TRIAL Course with 280 metres of elevation gain. Granfondo: 140 km | 3,250 m elevation gain Mediofondo: 99 km | 2,090 m elevation gain';
    const other={text:'Douro Granfondo 2027 dias 1 e 2 de maio de 2027 '+route};
    assert.equal(parsers.douro({text},other).routes[0].kind,'tt');
    assert.equal(parsers.douro({text:text.replace('140','142')},other),null);
});
test('protects prior declarations, skips recent results and rechecks the race day before requesting',async()=>{
    const s=simulation([{...capelas,raceFacts:{origin:'organizer'}},{...event('summer','15 MAI 2027'),sortDate:'2027-05-15'},
        {...event('leiria','27 FEV 2027 a 28 FEV 2027'),raceFacts:{origin:'primary',checkedAt:now.toISOString()}}],entry);
    await s.run();
    assert.equal(s.urls.length,0);
});
test('one denied request stops a domain without deleting anything or following alternative links',async()=>{
    const s=simulation([event('masseiras','07 FEV 2027'),event('viana','14 MAR 2027')],entry);
    let attempts=0;
    const result=await s.run({read:async()=>{attempts++;throw Object.assign(Error('private'),{status:429});}});
    assert.equal(result.rejected,2);
    assert.equal(attempts,1);
    assert.equal(s.saved.length,0);
    assert.doesNotMatch(JSON.stringify(result),/private/);
});
test('a document restriction is respected without hiding unrelated editions on the same host',async()=>{
    const s=simulation([event('masseiras','07 FEV 2027'),event('viana','14 MAR 2027')],'<meta name="robots" content="noindex">');
    const r=await s.run();
    assert.equal(r.rejected,2);
    assert.equal(s.urls.length,3);
    assert.equal(s.saved.length,0);
    assert.match(r.details.join(' '),/viana .*noindex/);
    assert.match(r.details.join(' '),/masseiras .*noindex/);
});
test('changed edition cannot republish old values or leak raw page data, preview has no writes',async()=>{
    const s=simulation([{...capelas,raceFacts:{origin:'editorial'}}],entry.replace('2027','2026'));
    await s.run({preview:true});
    assert.equal(s.saved.length,0);
    await s.run();
    assert.equal(s.saved[0].origin,'withheld');
    assert.equal(toPublicEvent({...capelas,raceFacts:s.saved[0]}).raceFacts,undefined);
});
