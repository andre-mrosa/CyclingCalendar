import { startCalendarSync } from '@/app/lib/scrapers/startSync';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(request) {
    if (process.env.VERCEL === '1') return Response.json({error:'Usa o GitHub Actions para iniciar a recolha.'}, {status:410,headers:{'Cache-Control':'no-store'}});
    if (!process.env.CRON_SECRET) {
        return Response.json({ success: false, error: 'Autenticação da tarefa agendada indisponível.' }, { status: 503 });
    }
    if (request.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
        return Response.json({ success: false, error: 'Não autorizado' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const scope = searchParams.get('scope') || 'weekly';
    if (searchParams.has('stage') || searchParams.has('runId') || !['daily', 'weekly','organizers'].includes(scope)) {
        return Response.json({ success: false, error: 'Etapas geridas pela fila; scope inválido.' }, { status: 400 });
    }
    try {
        const result = await startCalendarSync({ scope, triggeredBy: `CRON_VERCEL_${scope.toUpperCase()}`,fullHistorical:false });
        return Response.json(result, { status: 202 });
    } catch (error) {
        if (error.code === 'SCRAPER_ALREADY_RUNNING') return Response.json({ success: true, skipped: true, message: error.message });
        return Response.json({ success: false, error: error.message }, { status: 500 });
    }
}
