import { appendFile } from 'node:fs/promises';
import { notifyIndexNow, venueCoverage } from './indexnow.mjs';
import { lisbonWallClock } from '../app/utils/planning.js';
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
    const {all,upcoming} = venueCoverage(events,lisbonWallClock().slice(0,10));
    const line = (name,c) => [name,c.total,c.marked,c.withStreet,c.missingDay,c.missingPlace,c.other].join(' | ');
    const report = [
        '## Dados estruturados das provas', '',
        'Período | Edições | SportsEvent | Com rua ou praça | Sem dia | Sem local | Local insuficiente ou outra exclusão',
        '---|---:|---:|---:|---:|---:|---:',
        line('Em curso e futuras',upcoming),line('Total com arquivo',all),'',
        'A coluna SportsEvent mede as fichas com marcação, independentemente da indexação pelo Google.', '',
        '### Ligações adicionais por edição', '',
        upcoming.fpc+' edições FPC · '+upcoming.references+' referências adicionais · '+upcoming.checkedLinks+' anúncios verificados automaticamente · '+
        (upcoming.references-upcoming.checkedLinks)+' ligações de revisão editorial.', '',
        'Uma ligação ao anúncio não confirma o local exato, as distâncias ou o preço.', ''
    ].join('\n');
    console.log(report);
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, report);
    console.log('IndexNow',await notifyIndexNow(prisma,events));
} catch (error) {
    console.error(/^IndexNow HTTP \d{3}$/.test(error.message) ? error.message : 'IndexNow failed: '+error.name);
    process.exitCode = 1;
} finally {
    await prisma.$disconnect();
    await pool.end();
}
