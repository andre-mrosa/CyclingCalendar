import * as cheerio from 'cheerio';

// Each parser is limited to one reviewed edition and its published units.
// Never search the entire document for arbitrary distances or euro amounts.
const clean=s=>s.replace(/\s+/g,' ').trim();
const matches=(text,pattern)=>[...text.matchAll(pattern)];
function one(text,pattern){
    const hits=matches(text,pattern);
    return hits.length===1?hits[0]:null;
}
export function primaryPage(html,header=''){
    const $=cheerio.load(html);
    const directives=$('meta[name]').filter((_,e)=>/^(robots|cyclingcalendar)$/i.test($(e).attr('name')))
        .map((_,e)=>$(e).attr('content')).get().join(' ');
    if(/\b(?:none|noindex|nofollow|nosnippet|noarchive|noai|notrain)\b|max-snippet:\s*0/i.test(header+' '+directives))return null;
    $('script,style,noscript,svg,template,nav,footer,[hidden]').remove();
    $('br,p,li,div,h1,h2,h3,h4,h5,h6,section').after(' ');
    const text=clean($('body').text());
    if(/\b(?:cancelad[ao]|cancelled|canceled|adiad[ao]|postponed|provisóri[ao]s?|provisional|por confirmar|to be confirmed)\b/i.test(text))return null;
    return {text,title:clean($('title').text()),items:$('li').map((_,el)=>clean($(el).text())).get()};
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
    const tracks=one(text,/terá uma distância de (\d+)\s*km na versão Granfondo\. Haverá também duas distâncias mais curtas, uma denominada Mediofondo, com a extensão de (\d+)\s*km, e o Minifondo, com (\d+)\s*km\./gi);
    return tracks&&tracks.slice(1).map(Number);
}
function viana({text}){
    if(!/Viana Granfondo 2027 terá início às \d+h de domingo 14 de março,/i.test(text))return null;
    const tracks=bikeRoad(text);
    return tracks?{routes:tracks.map(km=>({km}))}:null;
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
export const parsers={maceira,leiria,ourique,masseiras,viana,douro,
    summer:page=>madeira(page,'summer'),autumn:page=>madeira(page,'autumn')};
