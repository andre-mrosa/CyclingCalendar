import {createHash} from 'node:crypto';
import {revalidateTag} from 'next/cache';
import {prisma} from '../../../lib/db';

export async function POST(request){
    const value=request.headers.get('authorization')||'';
    if(process.env.VERCEL_ENV!=='production'||!/^Bearer [a-f0-9]{64}$/.test(value))
        return new Response(null,{status:403});
    // Only the protected GitHub job can create this short-lived, single-use grant.
    const details=createHash('sha256').update(value.slice(7)).digest('hex');
    const result=await prisma.systemLog.deleteMany({where:{
        id:'operational-catalogue-v1-pending-refresh',details,
        createdAt:{gt:new Date(Date.now()-10*60000)}
    }});
    if(!result.count)return new Response(null,{status:403});
    revalidateTag('calendar-events',{expire:0});
    return new Response(null,{status:204});
}
