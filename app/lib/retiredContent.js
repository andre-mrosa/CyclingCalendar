// The proxy runs on every request. Keep the public catalogue and all classifiers out of its bundle.
export function retiredContentResponse() {
    return Response.json({ success: false, code: 'CONTENT_REMOVED', error: 'Consulta a página original da prova.' },
        { status: 410, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } });
}
