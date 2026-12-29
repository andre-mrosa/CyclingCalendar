import { PUBLIC_RELEASE_APPROVED, maintenanceResponse } from './app/lib/contentReleasePolicy';
import { retiredContentResponse } from './app/lib/retiredContent';
import { isPublicBootAsset } from './app/lib/publicBootAssets';
import { NextResponse } from 'next/server';

// Retired running races. Match only the withdrawn editions, never a future
// cycling event with a similar name. No database or page rendering required.
const retiredRaces = new Set([
  '/provas/sao-silvestre-do-oeste~Y2FicmVpcmEtc2FvLXNpbHZlc3RyZS1kby1vZXN0ZS0yMDI2',
  '/provas/sao-silvestre-do-algarve~Y2FicmVpcmEtc2FvLXNpbHZlc3RyZS1kby1hbGdhcnZlLTIwMjY',
]);

export default function proxy(request) {
  const url = new URL(request.url);
  // These resources stay retired even if a later, separately approved release opens.
  if (url.pathname.startsWith('/media/events/')) return retiredContentResponse();
  if (!PUBLIC_RELEASE_APPROVED) return maintenanceResponse(request.url);
  if (retiredRaces.has(url.pathname)) {
    return new Response('<!doctype html><html lang="pt"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Prova retirada | Cycling Calendar</title><main style="font:1rem system-ui;max-width:36rem;margin:10vh auto;padding:1rem"><img src="/logo.svg" width="42" height="42" alt=""><h1>Prova retirada do calendário</h1><p>Esta edição era uma corrida a pé.</p><a href="/">Ver provas de ciclismo</a></main></html>', {
      status: 410, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-Robots-Tag': 'noindex' },
    });
  }
  if (isPublicBootAsset(url.pathname)) return NextResponse.next();
  if (url.pathname.startsWith('/api/') && !['GET','HEAD','OPTIONS'].includes(request.method)) {
    const origin=request.headers.get('origin');
    if ((origin && origin!==url.origin) || request.headers.get('sec-fetch-site')==='cross-site')
      return new Response(null,{status:403});
  }
  return NextResponse.next();
}

export const config = {
  // Only immutable framework files skip the proxy altogether. Keep private
  // routes, retired content and application assets behind the release gate.
  matcher: ['/((?!_next/static/).*)'],
};
