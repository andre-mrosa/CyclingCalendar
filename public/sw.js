// Cache only our independent offline reader. Never cache authenticated HTML,
// APIs, Clerk, Google responses, imported pages or third-party media.
const appVersion = new URL(self.location.href).searchParams.get('app') || 'current';
const OFFLINE_CACHE = 'cycling-offline-shell-v4-' + (/^[a-zA-Z0-9._-]{1,100}$/.test(appVersion) ? appVersion : 'current');
const OFFLINE_ASSETS = ['/offline.html', '/offline.css', '/offline.js', '/offline-model.js', '/icon-192x192.png', '/icon-512x512.png', '/logo.svg', '/brand-maskable.png'];
// Race the complete response, not just its headers. Some mobile connections
// stay "online" while neither delivering a body nor rejecting the request.
async function boundedFetch(request, options = {}, milliseconds = 6000) {
    const controller = new AbortController();
    let timer;
    try {
        return await Promise.race([
            (async () => {
                const response = await fetch(request, { ...options, signal: controller.signal });
                await response.clone().arrayBuffer();
                return response;
            })(),
            new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('Network deadline')); }, milliseconds); }),
        ]);
    } finally { clearTimeout(timer); }
}
self.addEventListener('install', event => event.waitUntil((async () => {
    const responses = await Promise.all(OFFLINE_ASSETS.map(async path => {
        const response = await boundedFetch(new URL(path, self.location.origin), { cache: 'reload', credentials: 'omit' }, 10000);
        if (!response.ok || response.redirected) throw new Error('Offline reader unavailable');
        return [path, response];
    }));
    const cache = await caches.open(OFFLINE_CACHE);
    await Promise.all(responses.map(([path, response]) => cache.put(path, response)));
    await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
    await Promise.all((await caches.keys()).filter(key => key !== OFFLINE_CACHE && /^(cycling[-_]|workbox-precache|next-pwa)/.test(key)).map(key => caches.delete(key)));
    await self.clients.claim();
})()));
async function offlineResponse() {
    const cached = await (await caches.open(OFFLINE_CACHE)).match('/offline.html');
    if (cached) {
        const headers = new Headers(cached.headers);
        headers.set('X-Cycling-Offline', '1'); headers.set('Cache-Control', 'no-store'); headers.set('X-Robots-Tag', 'noindex, nofollow');
        return new Response(await cached.arrayBuffer(), { status: 200, headers });
    }
    return new Response('<!doctype html><html lang="pt"><meta name="viewport" content="width=device-width"><title>Sem ligação</title><h1>Sem ligação</h1><p>Abre a app uma vez com internet para preparar o modo offline.</p><a href="/">Tentar novamente</a></html>', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
self.addEventListener('fetch', event => {
    const request = event.request, url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== self.location.origin) return;
    if (OFFLINE_ASSETS.includes(url.pathname) && (!url.search || (url.pathname === '/brand-maskable.png' && url.search === '?v=2'))) {
        event.respondWith((async () => (await (await caches.open(OFFLINE_CACHE)).match(url.pathname)) || fetch(request))());
    } else if (request.mode === 'navigate') {
        event.respondWith((async () => {
            try {
                const response = await boundedFetch(request, { cache: 'no-store' });
                return response.status >= 500 ? offlineResponse() : response;
            } catch { return offlineResponse(); }
        })());
    }
});
self.addEventListener('push', event => {
    let message;
    try { message = event.data?.json(); } catch { /* Always display a visible notification. */ }
    event.waitUntil(self.registration.showNotification(message?.title || 'Cycling Calendar', {
        body: message?.body || 'Consulta as novidades dos teus favoritos.',
        icon: '/icon-192x192.png', badge: '/icon-192x192.png',
        tag: message?.tag || 'favorite-editions', renotify: false,
        data: { url: message?.editionList || message?.url || '/favoritos' },
    }));
});
function notificationDestination(notification) {
    const { origin } = self.location;
    try {
        const target = new URL(notification.data?.url || '/favoritos', origin);
        if (target.origin === origin && !target.username && !target.password) {
            if (target.pathname === '/favoritos' || target.pathname === '/minhas-provas') {
                // Older multi-event digests only supplied the favorites URL.
                if (notification.tag?.startsWith('favorite-editions') && !target.search) {
                    target.searchParams.set('plan', 'editions');
                }
                return target.href;
            }
            if (target.pathname.startsWith('/provas/') || target.pathname === '/definicoes') return target.href;
        }
    } catch { /* Invalid push payload. */ }
    return new URL('/favoritos', origin).href;
}

async function openNotification(url) {
    let tabs = [];
    try { tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }); }
    catch { /* A fresh window can still be opened. */ }
    const existing = tabs.find(tab => tab.url === url);
    // Never navigate away from an unrelated page, e.g. a form being edited.
    const tab = existing || tabs.find(tab => {
        const current = new URL(tab.url);
        return current.origin === self.location.origin && ['/minhas-provas', '/favoritos'].includes(current.pathname);
    });
    if (tab) {
        try {
            if (existing) return await tab.focus();
            const updated = await tab.navigate(url);
            if (updated) return await updated.focus();
        } catch { /* The tab may have closed, or the document may have changed. */ }
    }
    return self.clients.openWindow(url);
}
self.addEventListener('notificationclick', event => {
    event.notification.close();
    event.waitUntil(openNotification(notificationDestination(event.notification)));
});
