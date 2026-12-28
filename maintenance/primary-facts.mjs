import {readPublicResource} from '../app/lib/safeRemote.js';
import {originalEventUrl} from '../app/lib/publicEvent.js';
import {withRaceDay} from '../app/lib/merging/raceWeekend.js';
import {eventDateDisplay} from '../app/utils/eventDateDisplay.js';
import {isCancelled,lisbonWallClock} from '../app/utils/planning.js';
import {projectRaceFacts} from '../app/utils/raceFacts.js';
import {parsers,primaryPage} from './primary-parsers.mjs';
import {checks} from './reviewed-routes.mjs';
import {federationIdentities,startSources} from '../app/lib/federationMatch.js';
import {federationPlan,organizerPages,roadbook,startConfirmed,confirmsReference} from './fpc-organizers.mjs';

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
    {parser:'eurobec',eventId:'sg_eurobec-granfondo-2027',day:'2027-04-11',
        url:'https://bikeservice.pt/event/eurobec-granfondo/regulamento-eurobec-granfondo/'},
    {parser:'geres',eventId:'stopandgo-geres-granfondo-2027',day:'2027-06-06',
        url:'https://bikeservice.pt/event/geres-granfondo/regulamento-geres-granfondo/'},
    {parser:'ourem',eventId:'stopandgo-ourem-fatima-granfondo-2027',day:'2027-07-11',
        url:'https://bikeservice.pt/event/ourem-fatima-granfondo/regulamento-ourem-fatima-granfondo/'},
    {parser:'umpk',eventId:'recordepessoal-umpk2027-22-mai-2027',day:'2027-05-22',
        url:'https://www.recordepessoal.pt/evento/umpk2027'},
    {parser:'acdl',eventId:'sg_desafio-acdl-2027',day:'2027-07-17',end:'2027-07-18',
        url:'https://desafioacdl.pt/pt/regulamento'},
    {parser:'estrela',eventId:'sg_granfondo-serra-da-estrela-2027',day:'2027-06-27',
        url:'https://granfondoserradaestrela.com/'},
];

// Respect restrictions for CyclingCalendar and the general group. A rule
// addressed solely to an unrelated crawler is not a site-wide prohibition.
// Unknown directives and ambiguous exceptions remain closed.
export function accessPolicy(robots,path){
    const deny=reason=>({allowed:false,reason});
    let applicable=false,group=[],hasRules=false,delay=2500;
    for(const raw of robots.replaceAll('\u00ad','').split(/\r?\n/)){
        const line=raw.split('#')[0].trim();
        if(!line)continue;
        // Host is a canonical-host hint, never a request target or permission.
        // Only accept a bare hostname or HTTP(S) origin. Keep reading all rules.
        if(/^sitemap\s*:/i.test(line)||/^host\s*:\s*(?:https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}\/?$/i.test(line))continue;
        const agent=line.match(/^user-agent\s*:\s*([a-z0-9._*-]+)$/i);
        if(agent){
            if(hasRules)group=[];
            hasRules=false;
            group.push(agent[1].toLowerCase());
            continue;
        }
        if(!group.length||/^user-agent/i.test(line))return deny('estrutura desconhecida');
        hasRules=true;
        if(!group.some(a=>a==='*'||a==='cyclingcalendar'))continue;
        applicable=true;
        const pause=line.match(/^crawl-delay\s*:\s*(\d+(?:\.\d+)?)$/i);
        if(pause){
            delay=Math.max(delay,Math.ceil(Number(pause[1])*1000));
            if(delay>30000)return deny('intervalo superior a 30 segundos');
            continue;
        }
        if(/^allow\s*:/i.test(line))continue;
        if(/^content-signal\s*:/i.test(line))return deny('política de utilização requer revisão');
        const rule=line.match(/^disallow\s*:\s*(.*)$/i);
        if(!rule)return deny('diretiva não reconhecida');
        // A substring rule such as /*controller=...* applies to the export
        // endpoint, not every article. Complex or encoded rules stay closed.
        const substring=rule[1].match(/^\/\*([a-z0-9_=-]+)\*$/i);
        if(substring && !path.includes('%') && !path.toLowerCase().includes(substring[1].toLowerCase()))continue;
        const prefix=rule[1].split(/[*$%]/)[0];
        if(rule[1]&&path.toLowerCase().startsWith(prefix.toLowerCase()))return deny('Disallow aplicável ao endereço');
    }
    return applicable?{allowed:true,delay}:deny('sem regras aplicáveis confirmadas');
}
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
class Unavailable extends Error {}
class PageNotice extends Unavailable {}
function reader(read,wait,stats){
    const rules=new Map(),pages=new Map(),blocked=new Set();
    async function request(url,robots){
        stats.requests++;
        const type=robots?'text/plain':'text/html';
        const response=await read(url,{timeoutMs:10000,redirects:0,maxBytes:robots?512000:2000000,accept:type});
        if(response.contentType.trim()!==type){
            const mime=/^[a-z-]+\/[a-z0-9.+-]{1,36}$/.test(response.contentType)?response.contentType:'não identificado';
            throw new Unavailable((robots?'robots.txt':'página')+' · formato '+mime);
        }
        const text=response.buffer.toString('utf8');
        if(robots)return text;
        return primaryPage(text,response.robots,reason=>{throw new PageNotice(reason);},
            {startOnly:url===startSources.gravel114.url});
    }
    return async function page(url){
        if(pages.has(url))return pages.get(url);
        const {origin,hostname,pathname}=new URL(url);
        if(blocked.has(origin))throw new Unavailable(hostname+' suspenso neste ciclo');
        try{
            if(!url.startsWith('https://')||originalEventUrl(url)!==url||url.includes('?'))throw new Unavailable('URL não aceite');
            if(!rules.has(origin))rules.set(origin,await request(origin+'/robots.txt',true));
            const policy=accessPolicy(rules.get(origin),pathname);
            if(!policy.allowed)throw new Unavailable('robots.txt · '+policy.reason);
            await wait(policy.delay);
            const result=await request(url,false);
            pages.set(url,result);
            return result;
        }catch(error){
            // A document-specific notice (e.g. provisional course) applies
            // only to that document. Access errors suspend the whole host.
            if(!(error instanceof PageNotice))blocked.add(origin);
            const reason=error instanceof Unavailable?error.message:error.status?'HTTP '+error.status:
                ['ETIMEDOUT','ECONNRESET','ENOTFOUND','ECONNREFUSED'].includes(error.code)?error.code:'acesso indisponível';
            if(error instanceof PageNotice)throw new PageNotice(hostname+' · '+pathname+' · '+reason);
            throw new Unavailable(hostname+' · '+reason);
        }
    };
}

export async function collectPrimaryFacts(db,{now=new Date(),read=readPublicResource,wait=pause,preview=false}={}){
    const today=lisbonWallClock(now).slice(0,10);
    const stats={requests:0,updated:0,confirmed:0,rejected:0,recent:0,skipped:0,details:[]};
    const page=reader(read,wait,stats);
    const active=[...primarySources,...organizerPages].filter(c=>!c.day||today<=c.day);
    if(!active.length)return stats;
    const rows=await db.event.findMany({where:{OR:[
        {id:{in:active.map(c=>c.eventId).filter(Boolean)}},
        {source:{contains:'FPC'},sortDate:{gte:new Date(today+'T00:00:00Z')}}
    ]},select:{id:true,title:true,date:true,sortDate:true,source:true,tag:true,distrito:true,temporalEvidence:true,updatedAt:true,raceFacts:true}});
    const plan=federationPlan(rows,active,today);
    stats.fpc={rows:plan.candidates,matched:plan.matches.size,conflicts:plan.conflicts,confirmed:0,starts:0};
    for(const review of active){
        const cross=Object.hasOwn(federationIdentities,review.parser);
        const source=cross?plan.matches.get(review.parser):review;
        if(!source){
            stats.skipped++;
            stats.details.push(review.parser+' · sem correspondência FPC inequívoca');
            continue;
        }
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
        if(source.check&&prior&&!(prior.referenceOnly&&prior.federationKey===parser)&&
            !(prior.origin==='withheld'&&prior.federationKey===parser)){
            report('skipped','preservados os dados já existentes');continue;
        }
        if(cross&&prior?.sourceUrl&&prior.sourceUrl!==url){
            report('skipped','outra fonte já associada');continue;
        }
        if(prior&&!['editorial','primary','withheld'].includes(prior.origin)){
            report('skipped','dados protegidos');continue;
        }
        if(['primary','withheld'].includes(prior?.origin)&&Date.parse(prior.checkedAt)>now.getTime()-6*86400000){
            if(prior.origin==='primary')stats.recent++;
            report('skipped','já consultada esta semana');continue;
        }
        let data,startKey,referenceOnly=false;
        try{
            // Check the supporting regulation first when access is uncertain.
            const extra=secondUrl?await page(secondUrl):null;
            const main=await page(url);
            if(source.check)referenceOnly=confirmsReference(parser,main);
            else if(parser==='figueira')data=roadbook(main,day);
            else if(parser!=='gravel114')data=parsers[parser](main,extra,today);
            if(cross&&startConfirmed(parser,main,extra))startKey=parser;
        }catch(error){
            if(!(error instanceof Unavailable))throw error;
            report('rejected',error.message);
            if(cross&&error instanceof PageNotice&&prior?.federationKey===parser&&!preview){
                const result=await db.event.updateMany({where:{id:event.id,updatedAt:event.updatedAt},
                    data:{raceFacts:{origin:'withheld',day,checkedAt:now.toISOString(),federationKey:parser}}});
                stats.updated+=result.count;
            }
            continue;
        }
        const checkedAt=now.toISOString();
        const base={version:1,origin:'primary',checkedAt,day,validThrough:day};
        let facts=data&&projectRaceFacts({...data,...base},day,url,secondUrl);
        if(referenceOnly)facts={...base,sourceUrl:url,referenceOnly:true};
        if(startKey==='gravel114')facts={...base,sourceUrl:url,secondUrl,routes:[],fees:[]};
        if(cross&&facts){facts.federationKey=parser;facts.endDay=end||day;}
        if(facts&&startKey){facts.startKey=startKey;stats.fpc.starts++;}
        if(!facts){
            report('rejected','edição ou valores sem confirmação inequívoca');
            if(!prior)continue;
        }else{
            if(cross)stats.fpc.confirmed++;
            report('confirmed',referenceOnly?'anúncio da edição, sem métricas':(startKey?'partida confirmada · ':'')+facts.routes.length+' distâncias · '+facts.routes.filter(r=>r.gainM!=null).length+
                ' D+ · '+(facts.fees.length+(facts.quote?.fpcCents?2:Number(!!facts.quote)))+' tarifas');
        }
        if(preview)continue;
        // A readable page that no longer confirms this edition must not cause
        // the one-time editorial import to resurrect obsolete numbers.
        const raceFacts=facts||{origin:'withheld',day,checkedAt,...(cross&&{federationKey:parser})};
        const saved=await db.event.updateMany({where:{id:event.id,updatedAt:event.updatedAt},data:{raceFacts}});
        if(!saved.count)stats.details.push(parser+' · edição alterada em simultâneo, sem gravação');
        stats.updated+=saved.count;
    }
    return stats;
}
