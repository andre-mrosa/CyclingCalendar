import { prisma } from '@/app/lib/db';
import { revalidateTag } from 'next/cache';

export const dynamic = 'force-dynamic';

/**
 * GET /api/sync-version
 * 
 * Public, lightweight endpoint that returns the timestamp of the last
 * completed scrape or event edit. The client refreshes the calendar when
 * this timestamp changes.
 * 
 * Response: { version: "2026-08-29T17:00:00.000Z" | null }
 */
export async function GET() {
    try {
        // One database round trip per CDN miss. Only a trusted catalogue publication
        // can set this flag. Match the timestamp to avoid clearing a newer publication.
        const id = 'operational-catalogue-v1-pending-refresh';
        const [stamp] = await prisma.$queryRaw`
            SELECT GREATEST(
                (SELECT max("createdAt") FROM "SystemLog" WHERE "source"='SCRAPER'
                  AND "message" LIKE '%Sincronização global concluída%'),
                (SELECT max("updatedAt") FROM "Event")
            ) AS version,
            (SELECT "createdAt" FROM "SystemLog" WHERE id=${id}) AS pending`;
        const { version, pending } = stamp;
        if (pending && process.env.VERCEL_ENV === 'production') {
            revalidateTag('calendar-events', {expire:0});
            await prisma.systemLog.deleteMany({where:{id,createdAt:pending}});
        }

        return Response.json(
            { version: version ? version.toISOString() : null, appVersion: process.env.NEXT_PUBLIC_APP_VERSION },
            {
                headers: {
                    // Share the public stamp for one normal five-minute calendar refresh cycle.
                    'Cache-Control': 'public, max-age=0, s-maxage=300, stale-while-revalidate=30'
                }
            }
        );
    } catch (e) {
        return Response.json({ error: 'Sync version unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
}
