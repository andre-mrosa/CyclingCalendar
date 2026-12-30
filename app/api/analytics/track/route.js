import { cookies } from 'next/headers';
import { prisma } from '@/app/lib/db';
import { ANALYTICS_CONSENT_ACCEPTED, ANALYTICS_CONSENT_COOKIE } from '@/app/lib/analyticsConsent';
import { ANALYTICS_AGGREGATE_TYPES, analyticsAggregateKey, analyticsBucket, normalizeAnalyticsPath } from '@/app/lib/analyticsAggregate';

export const dynamic = 'force-dynamic';
const noStore={'Cache-Control':'no-store'};
let lastRetentionCleanup = 0;

export async function POST(request) {
    const cookieStore = await cookies();
    if (cookieStore.get(ANALYTICS_CONSENT_COOKIE)?.value !== ANALYTICS_CONSENT_ACCEPTED || cookieStore.get('cc_admin_device')?.value === '1') {
        return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
    }

    try {
        const raw = await request.text();
        if (raw.length > 12000) return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
        const input=JSON.parse(raw);
        const batch=Array.isArray(input?.batch)?input.batch:[input];
        if(batch.length>8)return new Response(null,{status:204,headers:noStore});
        const day=analyticsBucket();
        const unique=new Map();
        for(const payload of batch){
            if(!ANALYTICS_AGGREGATE_TYPES.includes(payload?.type))continue;
            const type=payload.type;
            const path=type==='SESSION_START'?'*':normalizeAnalyticsPath(payload.path);
            if(!path)continue;
            const targetId=type==='EVENT_OPEN'&&typeof payload.targetId==='string'&&
                payload.targetId.length>0&&payload.targetId.length<=180&&![...payload.targetId].some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127)?payload.targetId:null;
            const key=analyticsAggregateKey(day,type,path,targetId);
            const row=unique.get(key)||{key,day,type,path,targetId,count:0};
            row.count++;
            unique.set(key,row);
        }
        const targets=[...unique.values()].map(row=>row.targetId).filter(Boolean);
        if(targets.length){
            const valid=await prisma.event.findMany({where:{id:{in:targets},NOT:{source:{contains:'Quarentena'}}},select:{id:true}});
            for(const row of unique.values())if(row.targetId&&!valid.some(e=>e.id===row.targetId)){
                unique.delete(row.key);
                const key=analyticsAggregateKey(day,row.type,row.path,null);
                const other=unique.get(key);
                if(other)other.count+=row.count;
                else unique.set(key,{...row,key,targetId:null});
            }
        }
        if(!unique.size)return new Response(null,{status:204,headers:noStore});
        const writes=[...unique.values()].map(create=>prisma.analyticsAggregate.upsert({
            where:{key:create.key},create,update:{count:{increment:create.count}}
        }));
        if(writes.length===1)await writes[0];
        else await prisma.$transaction(writes);
        const now = Date.now();
        if (now - lastRetentionCleanup > 24 * 60 * 60 * 1000) {
            lastRetentionCleanup = now;
            const cutoff = analyticsBucket();
            cutoff.setUTCMonth(cutoff.getUTCMonth() - 13);
            prisma.analyticsAggregate.deleteMany({ where: { day: { lt: cutoff } } }).catch(() => {});
        }
        return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
    } catch (error) {
        console.error('Analytics aggregate write failed:', error?.message);
        return Response.json({ success: false }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
}
