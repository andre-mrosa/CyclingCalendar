import { notifyIndexNow } from './indexnow.mjs';
import { publishCatalogue, readCatalogue } from '../app/lib/publicCatalogue.js';

if (process.env.GITHUB_ACTIONS !== 'true' || process.env.GITHUB_REF !== 'refs/heads/master' ||
    !process.env.SCRAPER_DATABASE_URL) throw Error('IndexNow requires the production scraper environment');
process.env.POSTGRES_PRISMA_URL = process.env.SCRAPER_DATABASE_URL;
const { prisma, pool } = await import('../app/lib/db.js');
try {
    let events = await readCatalogue(prisma,'events');
    if (!events) {
        await publishCatalogue(prisma);
        events = await readCatalogue(prisma,'events');
    }
    if (!events?.length) throw Error('No consistent published snapshot');
    console.log('IndexNow',await notifyIndexNow(prisma,events));
} catch (error) {
    console.error(/^IndexNow HTTP \d{3}$/.test(error.message) ? error.message : 'IndexNow failed: '+error.name);
    process.exitCode = 1;
} finally {
    await prisma.$disconnect();
    await pool.end();
}
