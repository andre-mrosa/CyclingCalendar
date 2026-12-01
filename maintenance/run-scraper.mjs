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
        if (!result.initial.success || result.retries.some(retry => !retry.success) || result.retryAt) {
            process.exitCode = 1;
        }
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
