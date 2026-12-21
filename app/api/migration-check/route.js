import { timingSafeEqual } from 'node:crypto';
import { createClerkClient } from '@clerk/backend';
import { inspectAccounts } from '../../lib/accountMigration.js';

export const dynamic = 'force-dynamic';
export async function POST(request) {
    const key = process.env.ACCOUNT_INVENTORY_KEY?.trim();
    const token = Buffer.from(request.headers.get('authorization') || '');
    const expected = Buffer.from('Bearer ' + key);
    if(process.env.VERCEL_ENV!=='production' || !key || key.length<40 ||
        !process.env.CLERK_SECRET_KEY?.startsWith('sk_live_') ||
        token.length!==expected.length || !timingSafeEqual(token,expected)) return new Response(null,{status:404});
    try {
        const {counts}=await inspectAccounts(createClerkClient({secretKey:process.env.CLERK_SECRET_KEY}));
        return Response.json(counts,{headers:{'Cache-Control':'private, no-store'}});
    } catch {return new Response(null,{status:503});}
}
