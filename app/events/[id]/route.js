import { getPublicEvent } from '@/app/lib/getPublicCalendarEvents';
import { eventPath } from '@/app/lib/eventDiscovery';

// A direct response avoids streamed 200s and duplicate Location headers on
// the first ISR render. Cache only successful lookups at the edge.
export async function GET(request, { params }) {
    const { id } = await params;
    let event = await getPublicEvent(id);
    // Next can preserve escaped path delimiters in legacy route parameters.
    // Try the exact stored ID first so a literal "%23" is never misidentified.
    if (!event && /%[0-9a-f]{2}/i.test(id)) {
        try { event = await getPublicEvent(decodeURIComponent(id)); } catch (error) {
            if (!(error instanceof URIError)) throw error;
        }
    }
    if (!event) return new Response('<!doctype html><html lang="pt"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Prova não encontrada</title><main><h1>Prova não encontrada</h1><a href="/">Ver calendário de ciclismo</a></main></html>', {
        status:404, headers:{'Content-Type':'text/html; charset=utf-8','X-Robots-Tag':'noindex'},
    });
    return new Response(null, {status:308, headers:{
        Location:eventPath(event), 'Cache-Control':'public, max-age=300, s-maxage=86400',
    }});
}
