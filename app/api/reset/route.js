import { requireAdmin } from '@/app/lib/auth-helpers';
import { prisma } from '@/app/lib/db';

export async function POST() {
    const admin = await requireAdmin({fresh:true});
    if (!admin.authorized) return Response.json({ success: false, error: admin.error }, { status: admin.status });

    await prisma.event.updateMany({
        where: { source: 'FPC' },
        data: { programa: null }
    });
    return Response.json({ success: true });
}
