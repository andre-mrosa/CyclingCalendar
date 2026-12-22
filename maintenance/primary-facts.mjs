import {readPublicResource} from '../app/lib/safeRemote.js';
import {originalEventUrl} from '../app/lib/publicEvent.js';
import {withRaceDay} from '../app/lib/merging/raceWeekend.js';
import {eventDateDisplay} from '../app/utils/eventDateDisplay.js';
import {isCancelled,lisbonWallClock} from '../app/utils/planning.js';
import {projectRaceFacts} from '../app/utils/raceFacts.js';
import {parsers,primaryPage} from './primary-parsers.mjs';
import {checks} from './reviewed-routes.mjs';

// A closed list of event pages, distinct from licensed bulk sources. Never
// derive new URLs from scraped links, the event table or user submissions.
const reviewed=(parser,eventId)=>{
    const {day,end,url,secondUrl}=checks.find(c=>c.eventId===eventId);
    return {parser,eventId,day,end,url,secondUrl};
};
export const primarySources=[
    {parser:'maceira',eventId:'recordepessoal-ixrotadascapelas-maceira-10-jan-2027',day:'2027-01-10',
        url:'https://www.recordepessoal.pt/evento/ixrotadascapelas-maceira'},
    reviewed('leiria','cabreira-granfondo-leiria-region-2027'),
    reviewed('ourique','fpc-alentejo-gravel-07-NOV-2027'),
    reviewed('summer','fpc-trans-madeira-summer-2027-17-MAI-2027-a-22-MAI-2027'),
    reviewed('autumn','fpc-trans-madeira-autumn-2027-27-SET-2027-a-02-OUT-2027'),
    reviewed('masseiras','stopandgo-raid-das-masseiras-2027'),
    reviewed('viana','sg_viana-granfondo-by-ktm-2027'),
    reviewed('douro','stopandgo-uci-love-tiles-douro-granfondo-2027'),
];

// Only simple rules are supported. Refuse ambiguous files, even if an Allow
// might override a Disallow. Check all groups, including bot-specific ones.
export function allowedPath(robots,path){
    let general=false;
    for(const raw of robots.replaceAll('\u00ad','').split(/\r?\n/)){
        const line=raw.split('#')[0].trim();
        if(!line)continue;
        if(/^user-agent:\s*\*$/i.test(line))general=true;
        if(/^(user-agent|sitemap|allow):/i.test(line))continue;
        const rule=line.match(/^disallow:\s*(.*)$/i);
        if(!rule)return false;
        const prefix=rule[1].split(/[*$%]/)[0];
        if(rule[1]&&path.toLowerCase().startsWith(prefix.toLowerCase()))return false;
    }
    return general;
}
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
class Unavailable extends Error {}
function reader(read,wait,stats){
    const rules=new Map(),pages=new Map(),blocked=new Set();
    async function request(url,robots){
        stats.requests++;
        const type=robots?'text/plain':'text/html';
        const response=await read(url,{timeoutMs:10000,redirects:0,maxBytes:robots?512000:2000000,accept:type});
        if(response.contentType!==type)throw new Unavailable('formato inesperado');
        const text=response.buffer.toString('utf8');
        if(robots)return text;
        const page=primaryPage(text,response.robots);
        if(!page)throw new Unavailable('restrição ou edição por confirmar');
        return page;
    }
    return async function page(url){
        if(pages.has(url))return pages.get(url);
        const {origin,hostname,pathname}=new URL(url);
        if(blocked.has(origin))throw new Unavailable(hostname+' suspenso neste ciclo');
        try{
            if(!url.startsWith('https://')||originalEventUrl(url)!==url||url.includes('?'))throw new Unavailable('URL não aceite');
            if(!rules.has(origin))rules.set(origin,await request(origin+'/robots.txt',true));
            if(!allowedPath(rules.get(origin),pathname))throw new Unavailable('robots.txt não permite a consulta');
            await wait(2500);
            const result=await request(url,false);
            pages.set(url,result);
            return result;
        }catch(error){
            blocked.add(origin);
            const reason=error instanceof Unavailable?error.message:error.status?'HTTP '+error.status:
                ['ETIMEDOUT','ECONNRESET','ENOTFOUND','ECONNREFUSED'].includes(error.code)?error.code:'acesso indisponível';
            throw new Unavailable(hostname+' · '+reason);
        }
    };
}

export async function collectPrimaryFacts(db,{now=new Date(),read=readPublicResource,wait=pause,preview=false}={}){
    const today=lisbonWallClock(now).slice(0,10);
    const stats={requests:0,updated:0,confirmed:0,rejected:0,skipped:0,details:[]};
    const page=reader(read,wait,stats);
    const active=primarySources.filter(c=>today<=c.day);
    if(!active.length)return stats;
    const rows=await db.event.findMany({where:{id:{in:active.map(c=>c.eventId)}},
        select:{id:true,title:true,date:true,sortDate:true,source:true,temporalEvidence:true,updatedAt:true,raceFacts:true}});
    for(const source of active){
        const {eventId,parser,day,end,url,secondUrl}=source;
        const event=rows.find(row=>row.id===eventId);
        const report=(status,message)=>{
            stats[status]++;
            stats.details.push(parser+' · '+message);
        };
        if(!event||event.source.includes('Quarentena')||isCancelled(event)){
            report('skipped','ausente, em quarentena ou cancelada');continue;
        }
        const dates=eventDateDisplay(withRaceDay(event));
        if(dates.start!==day||dates.end!==(end||day)){
            report('skipped','datas diferentes');continue;
        }
        const prior=event.raceFacts;
        if(prior&&!['editorial','primary','withheld'].includes(prior.origin)){
            report('skipped','dados protegidos');continue;
        }
        if(['primary','withheld'].includes(prior?.origin)&&Date.parse(prior.checkedAt)>now.getTime()-6*86400000){
            report('skipped','já consultada esta semana');continue;
        }
        let data;
        try{
            // Check the supporting regulation first when access is uncertain.
            const extra=secondUrl?await page(secondUrl):null;
            data=parsers[parser](await page(url),extra,today);
        }catch(error){
            if(!(error instanceof Unavailable))throw error;
            report('rejected',error.message);continue;
        }
        const checkedAt=now.toISOString();
        const facts=data&&projectRaceFacts({...data,version:1,origin:'primary',checkedAt,day,validThrough:day},day,url,secondUrl);
        if(!facts){
            report('rejected','edição ou valores sem confirmação inequívoca');
            if(!prior)continue;
        }else{
            report('confirmed',facts.routes.length+' distâncias · '+facts.routes.filter(r=>r.gainM!=null).length+
                ' D+ · '+Number(!!facts.quote)+' tarifas');
        }
        if(preview)continue;
        // A readable page that no longer confirms this edition must not cause
        // the one-time editorial import to resurrect obsolete numbers.
        const raceFacts=facts||{origin:'withheld',day,checkedAt};
        const saved=await db.event.updateMany({where:{id:event.id,updatedAt:event.updatedAt},data:{raceFacts}});
        if(!saved.count)stats.details.push(parser+' · edição alterada em simultâneo, sem gravação');
        stats.updated+=saved.count;
    }
    return stats;
}
