import * as cheerio from 'cheerio';
import {validDay} from '../app/utils/raceFacts.js';

// Each parser is limited to one reviewed edition and its published units.
// Never search the entire document for arbitrary distances or euro amounts.
const clean=s=>s.replace(/\s+/g,' ').trim();
const matches=(text,pattern)=>[...text.matchAll(pattern)];
function one(text,pattern){
    const hits=matches(text,pattern);
    return hits.length===1?hits[0]:null;
}
export function primaryPage(html,header='',reject=()=>null,{startOnly=false}={}){
    const $=cheerio.load(html);
    const directives=$('meta[name]').filter((_,e)=>/^(robots|cyclingcalendar)$/i.test($(e).attr('name')))
        .map((_,e)=>$(e).attr('content')).get().join(' ');
    const meta=(header+' '+directives).match(/\b(?:none|noindex|nofollow|nosnippet|noarchive|noai|notrain)\b|max-snippet:\s*0/i);
    if(meta)return reject('restrição da página · '+clean(meta[0]));
    $('script,style,noscript,svg,template,nav,footer,[hidden]').remove();
    $('br,p,li,div,h1,h2,h3,h4,h5,h6,section').after(' ');
    const text=clean($('body').text());
    // A contingency clause is not an announcement of a cancellation.
    const notices=text.replace(/O evento poderá ser cancelado em virtude de causas naturais/gi,'')
        .replace(/caso o passeio (?:\(prova aberta\) )?seja adiado ou cancelado por motivos de força maior/gi,'')
        .replace(/caso se verifiquem estas condições a prova é cancelada ou reagendada por decisão da organização/gi,'');
    // Only the independently confirmed start is used for 114 Gravel Race.
    // Its two provisional routes never enter the numeric parsers.
    const scoped=startOnly?notices.replace(/Ambos os percursos são provisórios e poderão sofrer ajustes até à publicação do track oficial definitivo\./i,''):notices;
    const warning=scoped.match(/\b(?:cancelad[ao]|cancelled|canceled|adiad[ao]|postponed|provisóri[ao]s?|provisional|por confirmar|to be confirmed)\b/i);
    if(warning)return reject('aviso na edição · '+warning[0]);
    const tables=$('table').toArray().map(table=>$(table).find('tr').toArray()
        .map(row=>$(row).children('th,td').toArray().map(cell=>clean($(cell).text()))));
    return {text,title:clean($('title').text()),tables,items:$('li').map((_,el)=>clean($(el).text())).get()};
}
function maceira({title,text,items}){
    if(!/^IX Rota das Capelas - Maceira\b/i.test(title)||
        !/IX Rota das Capelas - Maceira realiza-se no dia 10 de Janeiro de 2027\b/i.test(text)||
        !/Valores:\s*BTT \d+\s*€ Caminhada/i.test(text))return null;
    const rates=items.filter(t=>/^BTT\b/i.test(t));
    const rate=rates.length===1&&rates[0].match(/^BTT (\d{1,4})\s*€$/i);
    // No registration window was specified. The route length is approximate.
    return rate?{quote:{cents:Number(rate[1])*100}}:null;
}
function leiria({text,items}){
    const dates=one(text,/Leiria Region Date Saturday 27\.02\.2027 - 28\.02\.2027 Distances \d+ - (\d+) - (\d+) km City Leiria/gi);
    if(!dates)return null;
    const list=items.filter(t=>/km (?:Gran|Medio)fondo/i.test(t));
    const routes=list.map(t=>t.match(/^(\d+)km (Gran|Medio)fondo \((\d+)m\+\)$/i));
    if(routes.length!==2||routes.some(r=>!r||r[1]!==dates[r[2].toLowerCase()==='gran'?2:1]))return null;
    // The TT in the header is rounded differently from the description.
    return {partial:true,routes:routes.map(r=>({km:+r[1],gainM:+r[3]}))};
}
function ourique({text,items}){
    const dates=one(text,/Alentejo Gravel Date Sunday 07\.11\.2027 Distances (\d+) - (\d+) km City Ourique/gi);
    const list=items.join('\n');
    const long=one(list,/^A (\d+)km course with (\d+)m of elevation will count as qualifier\b/gim);
    const short=one(list,/^A shorter (\d+)km variant counts as qualifier [^.\n]+\. Total elevation is (\d+)m\.?$/gim);
    if(!dates||!short||!long||dates[1]!==short[1]||dates[2]!==long[1])return null;
    return {routes:[{km:+short[1],gainM:+short[2]},{km:+long[1],gainM:+long[2]}]};
}
function madeira({title,text},season){
    const dates=season==='summer'?/Summer edition \(24th to 29th May 2027\)/i:
        /Autumn edition \(27th September to 2nd October 2027\)/i;
    if(!/^Trans Madeira\b/i.test(title)||!dates.test(text)||!/two events lined up for 2027/i.test(text))return null;
    const total=one(text,/ahead of you (\d+)km of riding\b/gi);
    // Neither daily averages nor the price of an all-inclusive package qualify.
    const stages=one(text,/in a (\d+)km route, divided into 6 days/gi);
    return total&&stages&&total[1]===stages[1]?{routes:[{km:+total[1],kind:'total'}]}:null;
}
function masseiras({text},overview,today){
    if(!/Raid das Masseiras 2027/i.test(text)||!/início às \d+:\d+ de 7 (?:de )?fevereiro de 2027/i.test(text)||
        !/Raid das Masseiras 2027/i.test(overview.text))return null;
    const track=one(text,/e outra de (\d+)\s*km e (\d+) metros de subida acumulada\./gi);
    const listed=one(overview.text,/duas distâncias, de (\d+)\s*km e \d+\s*km/gi);
    if(!track||!listed||track[1]!==listed[1])return null;
    const data={partial:true,routes:[{km:+track[1],gainM:+track[2],kind:'short'}]};
    const rate=one(text,/O custo da inscrição, até dia (\d{1,2}) de fevereiro às (\d\d)h(\d\d) é de (\d+)\s*€ ou até atingirmos o limite de participantes\./gi);
    if(rate){
        const until='2027-02-'+rate[1].padStart(2,'0');
        if(today<until)data.quote={until,time:rate[2]+':'+rate[3],cents:+rate[4]*100};
    }
    return data;
}
function bikeRoad(text){
    const tracks=one(text,/terá uma distância de (\d+)\s*km na versão Granfondo\. Haverá também duas distâncias mais curtas, uma denominada Mediofondo, com a extensão de (\d+)\s*km,? e o Minifondo, com (\d+)\s*km\./gi);
    return tracks&&tracks.slice(1).map(Number);
}
function roadRules(identity,month,monthNo){
    return ({text},_,today)=>{
        if(!identity.test(text))return null;
        const tracks=bikeRoad(text);
        if(!tracks||!(tracks[0]>tracks[1]&&tracks[1]>tracks[2]))return null;
        const data={routes:tracks.map(km=>({km}))};
        // Keep both published classes together. Never use the licence discount
        // as the default fee for filtering or summing a selection.
        const price=one(text,/Minifondo, Mediofondo e Granfondo[)|]?\s*até [aà]s 18h00 de (\d+) de (\S+?)(?: de 2027)?:\s*(\d+)\s*€\s*[-–]\s*(?:FEDERADOS\s*[-–]\s*)?Atletas Federados na Federação Portuguesa de Ciclismo\s*(\d+)\s*€\s*[-–]\s*(?:NÃO FEDERADOS\s*[-–]\s*)?Atletas NÃO Federados na Federação Portuguesa de Ciclismo/gi);
        const close=one(text,/As inscrições encerram quando atingidas as \d+ ou dia (\d+) de (\S+) de 2027 às 18h00/gi);
        if(!price||!close||close[1]!==price[1]||[close[2],price[2]].some(m=>m.toLowerCase()!==month))return data;
        const additional=matches(text,/Para não federados o custo é de (\d+) euros/gi);
        const licensed=matches(text,/será de (\d+) euros exclusivamente para federados/gi);
        if(additional.some(m=>m[1]!==price[4])||licensed.some(m=>m[1]!==price[3]))return data;
        const until='2027-'+monthNo+'-'+price[1].padStart(2,'0');
        if(today<until)data.quote={until,time:'18:00',cents:+price[4]*100,fpcCents:+price[3]*100};
        return data;
    };
}
const viana=roadRules(/Viana Granfondo 2027 terá início às \d+h de domingo 14 de março,/i,'março','03');
const eurobec=roadRules(/Eurobec Granfondo 2027 terá início às \d+h de domingo 11 de abril de 2027/i,'abril','04');
const geres=roadRules(/Gerês Granfondo terá início às \d+ horas de domingo 6 de junho de 2027/i,'junho','06');
const ourem=roadRules(/Ourém Fátima Granfondo 2027 realizar-se-á no dia 11 de julho de 2027/i,'julho','07');

function umpk({title,text}){
    if(!/^UMPK 2027\b/i.test(title)||!/Data 22 Maio 2027/i.test(text)||!/22 DE MAIO DE 2027 \(SÁBADO\)/i.test(text))return null;
    // The other category is in miles. Never label that distance as kilometres.
    const data={partial:true,routes:[],fees:[]};
    const km=one(text,/PARTIDA UMPK (\d+) KM\b/gi);
    const classKm=one(text,/UMPK (\d+) KM \(BTT \/ Gravel\)/gi);
    if(km&&km[1]===classKm?.[1])data.routes.push({km:+km[1]});
    const fees=one(text,/Preços \(Inscrição Individual\): Período de Inscrição Valor Fase Kickoff \(até 30 de novembro de 2026\) - \d+,00 € De 1 a 31 de dezembro de 2026 - (\d+),00 € De 1 de janeiro a 30 de abril de 2027 - (\d+),00 € De 1 a 20 de maio de 2027 - (\d+),00 € A inscrição inclui/gi);
    if(fees)data.fees=[{from:'2026-12-01',until:'2026-12-31',cents:+fees[1]*100},
        {from:'2027-01-01',until:'2027-04-30',cents:+fees[2]*100},
        {from:'2027-05-01',until:'2027-05-20',cents:+fees[3]*100}];
    return data.routes.length||data.fees.length?data:null;
}
function acdl({title,text,tables}){
    if(!/Regulamento Oficial 2027 \| Desafio ACDL/i.test(title)||!/17 e 18 de julho de 2027/i.test(text)||
        !/Abrem às 12:00H do dia 03 de setembro de 2026/i.test(text))return null;
    // Course lengths and gains are explicitly approximate. Read only the
    // minimum individual fee in each full-day phase, never the course table.
    const grids=tables.filter(t=>t[0]?.join('|')==='Fase|100 Km|200 Km|400 Km');
    if(grids.length!==1||grids[0].length!==4)return null;
    const fees=[];
    // Omit the partial opening day. These phases cover complete Lisbon days.
    let from='2026-09-04';
    for(const [deadline,...values] of grids[0].slice(1)){
        const end=deadline.match(/^Até (\d\d)\/(\d\d)\/(202[67]) · 23:59H$/);
        if(!end||values.length!==3||values.some(v=>!/^\d{1,4},\d\d €$/.test(v)))return null;
        const until=end[3]+'-'+end[2]+'-'+end[1];
        if(!validDay(until)||until<from||until>'2027-07-17')return null;
        fees.push({from,until,cents:Math.min(...values.map(v=>Number(v.replace(',','').replace(' €',''))))});
        from=new Date(Date.parse(until)+86400000).toISOString().slice(0,10);
    }
    return {fees};
}
function estrela({text,title}){
    if(!/^Granfondo Serra da Estrela/i.test(title)||!/Granfondo Serra da Estrela terá lugar no dia 27 de Junho de 2027/i.test(text))return null;
    const routes=[];
    for(const category of ['Granfondo','Mediofondo']){
        const distance=one(text,new RegExp(category+' (\\d+)\\s*km \\((\\d+)\\s*km \\+ (\\d+)\\s*km\\)','gi'));
        const gain=one(text,new RegExp(category+' (\\d{1,2}\\.\\d{3})\\s*m \\(d\\+\\)','gi'));
        if(!distance||!gain||Number(distance[1])!==Number(distance[2])+Number(distance[3]))return null;
        routes.push({km:+distance[1],gainM:Number(gain[1].replace('.',''))});
    }
    return {routes};
}
function douro({text},rules){
    if(!/Douro Granfondo 2027/i.test(rules.text)||!/dias 1 e 2 de maio de 2027/i.test(rules.text))return null;
    const tracks=bikeRoad(rules.text);
    const dates=one(text,/Douro Granfondo Date Sunday 02\.05\.2027 Distances (\d+) - (\d+) - (\d+) km City/gi);
    const tt=one(text,/TIME TRIAL [^.]{0,400}?with (\d+) metres of elevation gain\./gi);
    const road=matches(text,/\b(?:Gran|Medio)fondo: (\d+) km \| (\d{1,2},\d{3}) m elevation gain/gi);
    if(!tracks||!dates||!tt||road.length!==2||road.some((m,i)=>+m[1]!==tracks[i]||m[1]!==dates[3-i]))return null;
    return {routes:[{km:+dates[1],kind:'tt',gainM:+tt[1]},{km:tracks[2]},
        ...road.map(m=>({km:+m[1],gainM:Number(m[2].replace(',',''))}))]};
}
export const parsers={maceira,leiria,ourique,masseiras,viana,douro,eurobec,geres,ourem,umpk,acdl,estrela,
    summer:page=>madeira(page,'summer'),autumn:page=>madeira(page,'autumn')};
