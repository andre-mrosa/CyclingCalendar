import { startCalendarSync } from '@/app/lib/scrapers/startSync';
import { requireAdmin } from '@/app/lib/auth-helpers';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST(request) {
    if (process.env.VERCEL === '1') return Response.json({error:'Usa o GitHub Actions para iniciar a recolha.'}, {status:410,headers:{'Cache-Control':'no-store'}});
    const admin = await requireAdmin({fresh:true});
    if (!admin.authorized) return Response.json({ success: false, error: admin.error }, { status: admin.status });
    try {
        const { searchParams } = new URL(request.url);
        const scope=searchParams.get('scope')||'manual';
        if(!['manual','stopandgo'].includes(scope))return Response.json({success:false,error:'Fonte de sincronização inválida.'},{status:400});
        const result = await startCalendarSync({
            scope, triggeredBy: scope==='stopandgo'?'ADMIN_STOPANDGO':'ADMIN_MANUAL',
            fullHistorical: searchParams.get('history') === 'true',
            resume: searchParams.get('resume') === 'true',
        });
        return Response.json(result, { status: 202 });
    } catch (error) {
        const busy = error.code === 'SCRAPER_ALREADY_RUNNING';
        return Response.json({ success: false, alreadyRunning: busy, error: error.message },
            { status: busy ? 409 : 500, ...(busy ? { headers: { 'Retry-After': '30' } } : {}) });
    }
}
