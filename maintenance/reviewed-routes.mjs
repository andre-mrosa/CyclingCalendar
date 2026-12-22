import {Prisma} from '@prisma/client';
import {eventDateDisplay} from '../app/utils/eventDateDisplay.js';
import {isCancelled,lisbonWallClock} from '../app/utils/planning.js';
import {projectRaceFacts} from '../app/utils/raceFacts.js';

// One-off factual checks. No crawler, copied text, licence claim or recurring
// external requests. Never extend the verification date on a scheduled run.
// Cross-check: https://www.vadiagem.pt/eventos/viana-granfondo-by-ktm-2027
const checks=[{
    eventId:'sg_viana-granfondo-by-ktm-2027',day:'2027-03-14',
    url:'https://bikeservice.pt/event/viana-granfondo/regulamento-viana/',
    checkedAt:'2026-12-22T12:08:00.000Z',validThrough:'2027-03-14',
    routes:[{km:60},{km:80},{km:130}]
}];

export async function publishReviewedRoutes(db,now=new Date()){
    let count=0;
    for(const check of checks){
        if(lisbonWallClock(now).slice(0,10)>check.validThrough||new Date(check.checkedAt)>now)continue;
        const row=await db.event.findUnique({where:{id:check.eventId},
            select:{id:true,title:true,date:true,sortDate:true,source:true,temporalEvidence:true,updatedAt:true,raceFacts:true}});
        if(!row||row.raceFacts||isCancelled(row)||row.source.includes('Quarentena')||
            eventDateDisplay(row).start!==check.day)continue;
        const raceFacts=projectRaceFacts({...check,origin:'editorial',version:1},check.day,check.url);
        if(!raceFacts)throw Error('Invalid editorial data');
        const result=await db.event.updateMany({where:{id:row.id,updatedAt:row.updatedAt,raceFacts:{equals:Prisma.DbNull}},data:{raceFacts}});
        count+=result.count;
    }
    return count;
}
