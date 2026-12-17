import {prisma} from '@/app/lib/db';
import {requireAdmin} from '@/app/lib/auth-helpers';
import {readLogDetails} from '../../../lib/admin/scraperStatus.js';
export const dynamic='force-dynamic';
export async function GET(){
    const admin=await requireAdmin();if(!admin.authorized)return Response.json({error:'Unauthorized'},{status:admin.status});
    try{
        const [rows,logs]=await Promise.all([
            prisma.sourceQualitySnapshot.findMany({orderBy:{createdAt:'desc'},take:200}),
            prisma.systemLog.findMany({
                where:{source:'SCRAPER',OR:[{level:'ERROR'},{details:{contains:'"event": "source-page-unavailable"'}}]},
                select:{message:true,details:true,createdAt:true},orderBy:{createdAt:'desc'},take:120,
            }),
        ]);
        const seen=new Set(),latest=rows.filter(row=>{if(seen.has(row.scopeKey))return false;seen.add(row.scopeKey);return true;});
        const now=new Date();
        const ids={'Stop and Go':'stopandgo','Recorde Pessoal':'recordepessoal','MQ Series':'mq','Bairrada 150':'bairrada'};
        const diagnostics=logs.map(log=>({...log,details:readLogDetails(log)}));
        for(const row of latest){
            const id=ids[row.source]||row.source.toLowerCase();
            row.lastSuccessAt=rows.find(item=>item.scopeKey===row.scopeKey&&!item.issues.some(issue=>['partial','deferredPages','unreadCandidates'].includes(issue.code)))?.createdAt;
            row.overdue=['mq','bairrada'].includes(id)
                ? now.getUTCDate()>2&&row.createdAt.toISOString().slice(0,7)!==now.toISOString().slice(0,7)
                : now-row.createdAt>8*86400000;
            row.diagnostics=[...new Set(diagnostics.filter(({details})=>details.sourceId===id&&
                (id!=='fpc'||row.scopeKey==='FPC:'+details.year))
                .map(({message,details,createdAt})=>createdAt.toISOString().slice(0,10)+' · '+
                    message.replace('Stop and Go: Stop and Go:', 'Stop and Go:')+
                    (details.reason?' · '+details.reason:'')))].slice(0,8);
        }
        return Response.json({snapshots:latest},{headers:{'Cache-Control':'private, no-store'}});
    }catch{return Response.json({error:'Quality unavailable'},{status:503});}
}
