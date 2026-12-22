import {Prisma} from '@prisma/client';
import {eventDateDisplay} from '../app/utils/eventDateDisplay.js';
import {isCancelled,lisbonWallClock} from '../app/utils/planning.js';
import {projectRaceFacts} from '../app/utils/raceFacts.js';
import {withRaceDay} from '../app/lib/merging/raceWeekend.js';
import {originalEventUrl} from '../app/lib/publicEvent.js';

// One-off factual checks. No crawler, copied text, licence claim or recurring
// external requests. Never extend the verification date on a scheduled run.
// Cross-check: https://www.vadiagem.pt/eventos/viana-granfondo-by-ktm-2027
const checkedAt='2026-12-22T14:11:35.098Z';
export const checks=[{
    eventId:'sg_viana-granfondo-by-ktm-2027',day:'2027-03-14',
    url:'https://bikeservice.pt/event/viana-granfondo/regulamento-viana/',
    checkedAt:'2026-12-22T12:08:00.000Z',validThrough:'2027-03-14',
    routes:[{km:60},{km:80},{km:130}]
},{
    // Both official pages agree on 35 km, but disagree on the long course.
    eventId:'stopandgo-raid-das-masseiras-2027',day:'2027-02-07',checkedAt,
    url:'https://bikeservice.pt/event/raid-das-masseiras/regulamento-raid-das-masseiras/',
    secondUrl:'https://bikeservice.pt/event/raid-das-masseiras/inicial-raid-das-masseiras/',
    routes:[{km:35,gainM:110,kind:'short'}],partial:true,
    quote:{until:'2027-02-05',time:'17:00',cents:1600},
},{
    // The series header rounds the time trial differently. Only the two
    // road courses agree throughout the official listing.
    eventId:'cabreira-granfondo-leiria-region-2027',day:'2027-02-27',end:'2027-02-28',checkedAt,
    url:'https://ucigranfondoworldseries.com/en/granfondo-leiria-region/',
    routes:[{km:93,gainM:1000},{km:146,gainM:1478}],partial:true,
},{
    eventId:'stopandgo-uci-love-tiles-douro-granfondo-2027',day:'2027-05-01',end:'2027-05-02',checkedAt,
    url:'https://ucigranfondoworldseries.com/en/douro/',
    secondUrl:'https://bikeservice.pt/event/douro-granfondo/regulamento-douro-granfondo/',
    routes:[{km:16,gainM:280,kind:'tt'},{km:71},{km:99,gainM:2090},{km:140,gainM:3250}],
},{
    eventId:'fpc-trans-madeira-summer-2027-17-MAI-2027-a-22-MAI-2027',day:'2027-05-24',end:'2027-05-29',checkedAt,
    url:'https://trans-madeira.com/',routes:[{km:250,kind:'total'}],
},{
    eventId:'fpc-trans-madeira-autumn-2027-27-SET-2027-a-02-OUT-2027',day:'2027-09-27',end:'2027-10-02',checkedAt,
    url:'https://trans-madeira.com/',routes:[{km:250,kind:'total'}],
},{
    eventId:'fpc-alentejo-gravel-07-NOV-2027',day:'2027-11-07',checkedAt,
    url:'https://ucigravelworldseries.com/en/ourique-2027/',
    routes:[{km:84,gainM:1500},{km:119,gainM:1750}],
}];

export async function publishReviewedRoutes(db,now=new Date()){
    let count=0;
    const today=lisbonWallClock(now).slice(0,10);
    const active=checks.filter(check=>today<=(check.validThrough||check.day)&&new Date(check.checkedAt)<=now);
    if(!active.length)return 0;
    const rows=await db.event.findMany({where:{id:{in:active.map(check=>check.eventId)}},
        select:{id:true,title:true,date:true,sortDate:true,source:true,temporalEvidence:true,updatedAt:true,raceFacts:true}});
    for(const check of active){
        const row=rows.find(item=>item.id===check.eventId);
        if(!row||row.raceFacts||isCancelled(row)||row.source.includes('Quarentena'))continue;
        const dates=eventDateDisplay(withRaceDay(row));
        if(dates.start!==check.day||dates.end!==(check.end||check.day))continue;
        const raceFacts=projectRaceFacts({validThrough:check.day,...check,origin:'editorial',version:1},check.day,
            originalEventUrl(check.url),originalEventUrl(check.secondUrl));
        if(!raceFacts)throw Error('Invalid editorial data');
        const result=await db.event.updateMany({where:{id:row.id,updatedAt:row.updatedAt,raceFacts:{equals:Prisma.DbNull}},data:{raceFacts}});
        count+=result.count;
    }
    return count;
}
