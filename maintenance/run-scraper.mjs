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
    const { stopAndGoSchedule, stopAndGoGate } = await import('../app/lib/scrapers/stopandgoSchedule.js');
    let schedule;
    async function collect() {
        if (scope === 'stopandgo') {
            const { prisma } = await import('../app/lib/db.js');
            schedule = await stopAndGoSchedule(prisma, process.env.RECOVERY_ONLY === 'true');
            if (schedule.skip) {
                const message = 'Stop and Go ignorada · ' + schedule.reason + '. Sem pedidos à fonte.';
                console.log(message);
                if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, message + '\n');
                return false;
            }
        }
        const { runScraperJob } = await import('../app/lib/scrapers/runScraperJob.js');
        const result = await runScraperJob(scope, {retryWaitBudgetMs: 10 * 60000});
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
                if (item.skippedUntil) {
                    lines.push('  - Stop and Go ignorada até ' + item.skippedUntil);
                    continue;
                }
                lines.push(`  - ${item.stage} · ${item.discovered ?? '—'} candidatas · ${item.saved ?? '—'} guardadas · ${item.deferred || 0} adiadas · ${item.cached || 0} em cache`);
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
        const publish = scope !== 'stopandgo' || runs.some(run => run.coverage.some(item => item.saved > 0));
        if (publish) {
            const { publishCatalogue } = await import('../app/lib/publicCatalogue.js');
            const { prisma } = await import('../app/lib/db.js');
            console.log('Catálogo público', await publishCatalogue(prisma));
        }
        if (partial) process.exitCode = 1;
        return publish;
    }
    try {
        const publish = await collect();
        if (!publish && process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, 'unchanged=true\n');
    } catch (error) {
        console.error('A recolha falhou:', error.code || error.name);
        process.exitCode = 1;
    } finally {
        const { prisma, pool } = await import('../app/lib/db.js').catch(() => ({}));
        try {
            if (prisma && process.env.GITHUB_OUTPUT && ['weekly','stopandgo'].includes(scope)) {
                const gate = schedule?.skip ? null : await stopAndGoGate(prisma);
                const wake = schedule?.skip ? schedule.wake : gate?.until || 0;
                // Even a new refusal that ends the job as partial must leave a timer.
                await appendFile(process.env.GITHUB_OUTPUT, 'wake=' + wake + '\n');
                await appendFile('stopandgo-wake.txt', String(wake) + '\n');
            }
        } finally {
            await prisma?.$disconnect();
            await pool?.end();
        }
    }
}
