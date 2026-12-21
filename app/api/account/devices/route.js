import {prisma} from '../../../lib/db.js';
import {auth} from '../../../lib/sessionServer.js';
import {privateJson,sameOriginJson} from '../../../lib/requestBody.js';

export const dynamic='force-dynamic';
export async function GET(){
    const {userId,sessionId}=await auth();
    if(!userId)return privateJson({},401);
    const rows=await prisma.ccSession.findMany({where:{userId,expiresAt:{gt:new Date()}},
        select:{id:true,createdAt:true,userAgent:true},orderBy:{createdAt:'desc'},take:60});
    return privateJson(rows.map(row=>({...row,current:row.id===sessionId})));
}
export async function POST(request){
    const {userId,sessionId}=await auth();
    if(!userId)return privateJson({},401);
    let id;
    try{({id}=await sameOriginJson(request));}catch{return privateJson({},400);}
    if(typeof id!=='string'||id===sessionId)return privateJson({},400);
    await prisma.ccSession.deleteMany({where:{userId,id}});
    return privateJson({success:true});
}
