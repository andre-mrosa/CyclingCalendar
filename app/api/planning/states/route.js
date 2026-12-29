import {auth} from '@/app/lib/sessionServer';
import {prisma} from '@/app/lib/db';
import {sameOriginJson,privateJson,requestError} from '@/app/lib/requestBody';
import {getPublicEvent} from '@/app/lib/getPublicCalendarEvents';
import {cleanPlan, roles, sundayKey} from '../../../utils/participationPlan.js';

export const dynamic = 'force-dynamic';
const statuses = ['interested','going','registered','dismissed'];
const invalid = () => requestError(400,'Invalid participation');

export async function GET(request) {
    const {userId} = await auth();
    if (!userId) return privateJson({error:'Unauthorized'},401);
    const season = request && new URL(request.url).searchParams.get('season') === '1';
    try {
        const [states, blocks] = await Promise.all([
            prisma.eventParticipation.findMany({where:{userId},select:{
                eventId:true,status:true,role:true,updatedAt:true,plan:Boolean(season)
            },take:500,orderBy:{updatedAt:'desc'}}),
            season ? prisma.seasonWeekend.findMany({where:{userId},select:{sunday:true}}) : []
        ]);
        return privateJson({states,...(season ? {weekends:blocks.map(b=>b.sunday)} : {})});
    } catch {return privateJson({error:'Unavailable'},503);}
}

function validate(row) {
    if (!row || !['',...statuses].includes(row.status)) throw invalid();
    const ids = [...new Set([row.eventId,...(Array.isArray(row.aliases)?row.aliases:[])])];
    if (ids.length>50 || ids.some(id=>typeof id!=='string'||!id||id.length>1000)) throw invalid();
    if (row.role!==undefined && !roles.includes(row.role)) throw invalid();
    let plan;
    if (row.plan!==undefined) {
        try { plan=cleanPlan(row.plan); } catch { throw invalid(); }
    }
    return {eventId:row.eventId,ids,status:row.status,role:row.role,plan};
}

async function writeRow(tx,userId,row) {
    const {eventId,ids,status} = row;
    const table=tx.eventParticipation;
    const where={userId,eventId:{in:ids}};
    if (!status) {
        await table.deleteMany({where});
        return {eventId,aliases:ids,status};
    }
    // A reclassified or merged edition can have a new canonical id.
    const previous=await table.findFirst({where,orderBy:{updatedAt:'desc'}});
    if (!previous && await table.count({where:{userId}})>=500) throw requestError(409,'Planning limit');
    if (ids.length>1) await table.deleteMany({where:{userId,eventId:{in:ids.slice(1)}}});
    const role=status==='dismissed'?'undecided':row.role??previous?.role??'undecided';
    const plan=status==='dismissed'?{}:row.plan??previous?.plan??{};
    const data={status,role,plan};
    await table.upsert({where:{userId_eventId:{userId,eventId}},create:{userId,eventId,...data},update:data});
    return {eventId,aliases:ids,status,role,...(row.plan!==undefined ? {plan} : {})};
}

export async function PUT(request) {
    const {userId}=await auth();
    if (!userId) return privateJson({error:'Unauthorized'},401);
    try {
        const body=await sameOriginJson(request);
        if (!body || typeof body!=='object' || (body.account!==undefined && body.account!==userId)) throw invalid();
        const result=await save(userId,body);
        return privateJson({success:true,...result});
    } catch(e) {return privateJson({error:e.status?e.message:'Unavailable'},e.status||503);}
}

async function save(userId,body) {
    const options={isolationLevel:'Serializable'};
    if ('sunday' in body) {
        const {sunday,blocked}=body;
        if(!sundayKey(sunday)||typeof blocked!=='boolean') throw invalid();
        await prisma.$transaction(async tx=>{
            if (!blocked) return tx.seasonWeekend.deleteMany({where:{sunday,userId}});
            if(await tx.seasonWeekend.count({where:{userId}})>=520)throw requestError(409,'Weekend limit');
            await tx.seasonWeekend.upsert({where:{userId_sunday:{userId,sunday}},create:{userId,sunday},update:{}});
        },options);
        return {sunday,blocked};
    }
    const input=body.choices??[body];
    if(!Array.isArray(input)||!input.length||input.length>2) throw invalid();
    const rows=input.map(validate);
    if(rows.length===2 && rows[0].ids.some(id=>rows[1].ids.includes(id))) throw invalid();
    await Promise.all(rows.map(async row=>{
        if(row.status && !await getPublicEvent(row.eventId)) throw requestError(404,'Unknown event');
    }));
    return prisma.$transaction(async tx=>{
        const states=[];
        for (const row of rows) states.push(await writeRow(tx,userId,row));
        return {states};
    },options);
}
