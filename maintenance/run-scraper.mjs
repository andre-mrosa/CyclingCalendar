import { appendFile } from 'node:fs/promises';

const scope = process.argv[2];
const scraperDatabase = process.env.SCRAPER_DATABASE_URL;

if (process.argv.length !== 3 || !['weekly', 'fpc', 'organizers', 'stopandgo'].includes(scope)) {
    console.error('Uso: node maintenance/run-scraper.mjs <weekly|fpc|organizers|stopandgo>');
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
        const recovered = result.retries.length > 0 && runs.at(-1).success && !result.retryAt &&
            result.initial.incompleteStages.length > 0 &&
            result.initial.incompleteStages.every(item => item.stage === 'stopandgo' && item.httpStatus === 429);
        const partial = !recovered && (runs.some(run => !run.success) || Boolean(result.retryAt));
        const deferred = runs.at(-1).coverage.some(item => item.deferred > 0);
        const outcome = partial ? 'Recolha parcial' : deferred ? 'Recolha com páginas adiadas' : recovered ? 'Recolha recuperada' : 'Recolha concluída';
        const lines = [`## ${outcome}`, ''];
        for (const run of runs) {
            lines.push(`- **${run.scope}** · ${run.success ? 'concluída' : 'parcial'} · \`${run.runId}\``);
            for (const { stage, httpStatus, retryAt } of run.incompleteStages) {
                const status = httpStatus ? ` · HTTP ${httpStatus}` : '';
                const cooldown = retryAt ? ` · aguardar até ${retryAt}` : '';
                lines.push(`  - ${stage}${status}${cooldown}`);
            }
            for (const item of run.coverage) {
                lines.push(`  - ${item.stage} · ${item.discovered ?? '—'} candidatas · ${item.saved ?? '—'} processadas · ${item.deferred || 0} adiadas · ${item.cached || 0} em cache`);
                if (item.created != null) {
                    lines.push('    - ' + (item.dateRevisions || 0) + ' datas revistas · ' + (item.unclassified || 0) + ' sem modalidade confirmada');
                    lines.push(`    - ${item.created} novas · ${item.updated} atualizadas · ${item.merged} associadas a provas existentes (inclui ${item.editionAliases || 0} variantes da mesma edição) · ${item.quarantined} em quarentena`);
                }
                lines.push(`    - ${item.past || 0} passadas · ${item.outsideYears || 0} fora da época · ${item.nonCycling || 0} de outras modalidades · ${item.unavailable || 0} indisponíveis · ${item.failed || 0} falhas · ${item.unresolved || 0} pendentes`);
            }
        }
        const summary = lines.join('\n') + '\n';
        if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
        console.log(summary);
        if (deferred || partial) console.log('::warning::' + outcome + '. Consultar o resumo por fonte.');
        if (scope !== 'stopandgo' || runs.some(run => run.coverage.some(item => item.saved > 0))) {
            const { publishCatalogue } = await import('../app/lib/publicCatalogue.js');
            const { prisma } = await import('../app/lib/db.js');
            console.log('Catálogo público', await publishCatalogue(prisma));
        }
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
