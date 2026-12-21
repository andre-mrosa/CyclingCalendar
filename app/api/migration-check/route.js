import { timingSafeEqual } from 'node:crypto';
import { createClerkClient } from '@clerk/backend';
import { inspectAccounts, importAccounts } from '../../lib/accountMigration.js';
import { prisma } from '../../lib/db.js';

export const dynamic = 'force-dynamic';
export async function POST(request) {
    const key = process.env.ACCOUNT_INVENTORY_KEY?.trim();
    const token = Buffer.from(request.headers.get('authorization') || '');
    const expected = Buffer.from('Bearer ' + key);
    if(process.env.VERCEL_ENV!=='production' || !key || key.length<40 ||
        !process.env.CLERK_SECRET_KEY?.startsWith('sk_live_') ||
        token.length!==expected.length || !timingSafeEqual(token,expected)) return new Response(null,{status:404});
    try {
        const inventory=await inspectAccounts(createClerkClient({secretKey:process.env.CLERK_SECRET_KEY}));
        const {counts}=inventory;
        const ready=!!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET &&
            process.env.BETTER_AUTH_SECRET && process.env.RESEND_API_KEY && process.env.EDITION_ALERTS_FROM_EMAIL);
        const existing=await prisma.ccUser.count();
        const apply=request.headers.get('x-action')==='import';
        if (apply && (!ready || existing || counts.total!==2 || counts.google!==1 || counts.emailOnly!==1)) return new Response(null,{status:409});
        const imported=apply ? await importAccounts(prisma,inventory) : 0;
        return Response.json({...counts,existing,ready,imported},{headers:{'Cache-Control':'private, no-store'}});
    } catch {return new Response(null,{status:503});}
}
