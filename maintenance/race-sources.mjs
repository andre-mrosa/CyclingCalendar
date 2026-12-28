import * as cheerio from 'cheerio';
import {validDay,raceNumbers} from '../app/utils/raceFacts.js';
import {eventDateDisplay} from '../app/utils/eventDateDisplay.js';
import {lisbonWallClock,isCancelled} from '../app/utils/planning.js';
import {originalEventUrl} from '../app/lib/publicEvent.js';
import {readPublicResource} from '../app/lib/safeRemote.js';
import {parsePublishedRaceDate} from '../app/lib/scrapers/publishedDates.js';
import {parseBairrada,ORGANIZER_PAGES} from '../app/lib/scrapers/organizerParser.js';

// Only records in the reviewed manifest on master can cause requests.
// The application's minimal-source list is NOT a licence to collect these fields.
export function approvedSource(row,today) {
    if(!row||!validDay(row.day)||!validDay(row.until)||row.day<today||row.until<today||
        !row.eventId||!['written','open-license'].includes(row.basis)||
        typeof row.evidence!=='string'||!/^[a-z0-9_-]{3,80}$/i.test(row.evidence)||
        row.robotsReviewed!==true||!['mq','bairrada','feed'].includes(row.parser)||
        !Array.isArray(row.fields)||!row.fields.length||!row.fields.every(f=>['km','gainM','fees'].includes(f))||
        row.fields.includes('gainM')&&!row.fields.includes('km'))return false;
    if(typeof row.url!=='string'||!row.url.startsWith('https://')||originalEventUrl(row.url)!==row.url||row.url.includes('?'))return false;
    return row.parser==='feed'||row.url===ORGANIZER_PAGES[row.parser];
}

function mqData(html,day){
    const $=cheerio.load(html);
    if($('.hub-date').length!==1||$('.hub-stats-strip').length!==1||
        parsePublishedRaceDate($('.hub-date').text().split('·')[0])?.endDate!==day)return null;
    const values=$('.hub-stats-strip .hub-stat-item').map((_,node)=>$(node).text().replace(/\s+/g,'')).get();
    const km=values.map(v=>v.match(/^(\d+(?:,\d{1,2})?)km$/i)).filter(Boolean);
    const gain=values.map(v=>v.match(/^(\d{1,3}(?:\.\d{3})*|\d+)md\+$/i)).filter(Boolean);
    if(km.length!==1)return null;
    return {routes:[{km:Number(km[0][1].replace(',','.')),gainM:gain.length===1?Number(gain[0][1].replaceAll('.','')):null}]};
}

function bairradaData(html,day){
    const [row]=parseBairrada(html);
    if(row._warnings||row.temporalEvidence.race.value!==day)return null;
    const $=cheerio.load(html),routes=[],fees=[];
    const km=$('.registration-side .reg-number').text().trim().match(/^(\d+)\s*km$/i);
    if(km)routes.push({km:Number(km[1])});
    const phases=$('.rules p').filter((_,el)=>/^\s*\d+\.?ª\s*fase/i.test($(el).text()));
    if(phases.length===2&&row.registrationOpensAt&&row.registrationClosesAt){
        const prices=phases.map((_,el)=>{
            const items=$(el).next('ul').find('li').filter((_,li)=>/^\s*individual\s*:/i.test($(li).text()));
            const m=items.text().trim().match(/^individual\s*:\s*(\d{1,4}),(\d\d)\s*€$/i);
            return items.length===1&&m?Number(m[1])*100+Number(m[2]):null;
        }).get();
        const cut=phases.eq(0).text().match(/até\s+(\d+ de \S+ de 20\d\d)\s*\(23h59\)/i);
        const next=phases.eq(1).text().match(/\bde\s+(\d+ de \S+)\s+a\s+(\d+ de \S+ de (20\d\d))\s*\(23h59\)/i);
        const until=cut&&parsePublishedRaceDate(cut[1])?.endDate;
        const from=next&&parsePublishedRaceDate(next[1]+' de '+next[3])?.endDate;
        if(prices.length===2&&Date.parse(from)-Date.parse(until)===86400000&&
            parsePublishedRaceDate(next[2])?.endDate===row.registrationClosesAt.slice(0,10)){
            fees.push({from:row.registrationOpensAt.slice(0,10),until,cents:prices[0]},
                {from,until:row.registrationClosesAt.slice(0,10),cents:prices[1]});
        }
    }
    return {routes,fees};
}

export function parseSource(row,text) {
    let data;
    if(row.parser==='feed'){
        data=JSON.parse(text);
        if(data.version!==1||data.day!==row.day||data.eventId!==row.eventId||data.currency!=='EUR'||data.unit!=='individual')return null;
    }else if(row.parser==='mq')data=mqData(text,row.day);
    else if(row.parser==='bairrada')data=bairradaData(text,row.day);
    if(!data)return null;
    const routes=row.fields.includes('km')?(data.routes||[]).map(r=>({km:r.km,gainM:row.fields.includes('gainM')?r.gainM:null})):[];
    return raceNumbers({routes,fees:row.fields.includes('fees')?data.fees:[]},row.day);
}

export async function collectRaceFacts(db,manifest,{now=new Date(),read=readPublicResource,preview=false,warn=console.warn}={}){
    const today=lisbonWallClock(now).slice(0,10);
    const summary={configured:manifest.length,requested:0,updated:0,skipped:0,failed:0};
    const seen=new Set(),blocked=new Set();
    for(const row of manifest){
        if(!approvedSource(row,today)){
            if(row?.day<today||row?.until<today)summary.skipped++;
            else summary.failed++;
            continue;
        }
        const host=new URL(row.url).hostname;
        if(blocked.has(host)){summary.skipped++;continue;}
        const event=await db.event.findUnique({where:{id:row.eventId},select:{
            id:true,title:true,date:true,sortDate:true,source:true,temporalEvidence:true,updatedAt:true,raceFacts:true}});
        if(!event||event.source.includes('Quarentena')||eventDateDisplay(event).start!==row.day||isCancelled(event)||
           event.raceFacts?.origin==='organizer'||(!event.raceFacts?.referenceOnly&&Date.parse(event.raceFacts?.checkedAt)>now.getTime()-6*86400000)){
            summary.skipped++;continue;
        }
        if(seen.has(host))await new Promise(r=>setTimeout(r,2500));
        seen.add(host);
        let facts;
        try{
            summary.requested++;
            const response=await read(row.url,{maxBytes:2000000,timeoutMs:10000,redirects:0,accept:row.parser==='feed'?'application/json':'text/html'});
            if(response.contentType!==(row.parser==='feed'?'application/json':'text/html'))throw Error();
            facts=parseSource(row,response.buffer.toString('utf8'));
            if(!facts)throw Error();
        }catch{
            blocked.add(host);
            warn('::warning::Fonte '+host+' indisponível ou sem valores inequívocos. Sem novas tentativas neste ciclo.');
            summary.failed++;continue;
        }
        const raceFacts={version:1,day:row.day,sourceUrl:row.url,checkedAt:now.toISOString(),origin:'feed',
            validThrough:row.until<row.day?row.until:row.day,...facts};
        if(!preview){
            const saved=await db.event.updateMany({where:{id:event.id,updatedAt:event.updatedAt},data:{raceFacts}});
            if(saved.count)summary.updated++;else summary.skipped++;
        }
    }
    return summary;
}
