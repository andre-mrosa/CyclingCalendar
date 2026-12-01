import { appendFile } from 'node:fs/promises';

const scope = process.argv[2];
const scraperDatabase = process.env.SCRAPER_DATABASE_URL;

if (process.argv.length !== 3 || !['weekly', 'organizers', 'stopandgo'].includes(scope)) {
    console.error('Uso: node maintenance/run-scraper.mjs <weekly|organizers|stopandgo>');
    process.exitCode = 1;
} else if (!scraperDatabase?.trim()) {
    console.error('Define SCRAPER_DATABASE_URL com a ligação PostgreSQL da recolha.');
    process.exitCode = 1;
} else {
    // Load Prisma only after setting the dedicated connection.
    process.env.POSTGRES_PRISMA_URL = scraperDatabase;
    try {
        const { runScraperJob } = await import('../app/lib/scrapers/runScraperJob.js');
        const result = await runScraperJob(scope);
        console.log(JSON.stringify(result));
        const runs = [result.initial, ...result.retries];
        const partial = runs.some(run => !run.success) || Boolean(result.retryAt);
        const outcome = partial ? 'Recolha parcial' : 'Recolha concluída';
        const lines = [`## ${outcome}`, ''];
        for (const run of runs) {
            lines.push(`- **${run.scope}** · ${run.success ? 'concluída' : 'parcial'} · \`${run.runId}\``);
            for (const { stage, httpStatus, retryAt } of run.incompleteStages) {
                const status = httpStatus ? ` · HTTP ${httpStatus}` : '';
                const cooldown = retryAt ? ` · aguardar até ${retryAt}` : '';
                lines.push(`  - ${stage}${status}${cooldown}`);
            }
        }
        const summary = lines.join('\n') + '\n';
        if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
        console.log(summary);
        if (partial) process.exitCode = 1;
    } catch (error) {
        console.error('A recolha falhou:', error.code || error.name);
        process.exitCode = 1;
    } finally {
        const { prisma, pool } = await import('../app/lib/db.js').catch(() => ({}));
        try {
            await prisma?.$disconnect();
        } finally {
            await pool?.end();
        }
    }
}
