import { PUBLIC_RELEASE_APPROVED, maintenanceResponse } from './app/lib/contentReleasePolicy';
import { retiredContentResponse } from './app/lib/publicEvent';
import { isPublicBootAsset } from './app/lib/publicBootAssets';
import { NextResponse } from 'next/server';

export default function proxy(request) {
  const url = new URL(request.url);
  // These resources stay retired even if a later, separately approved release opens.
  if (url.pathname.startsWith('/media/events/')) return retiredContentResponse();
  if (!PUBLIC_RELEASE_APPROVED) return maintenanceResponse(request.url);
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
