import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { logError } from '../logger.js';
import { withScraperPipeline } from './unifiedPipeline.js';
import { MAX_AUTOMATIC_RETRIES, RETRY_DELAY_MS } from './stopandgoAccess.js';

async function collect(scope, triggeredBy, now) {
    const runId = randomUUID();
    const startedAt = new Date(now()).toISOString();
    return withScraperPipeline(runId, async runStage => {
        let options = { scope, startedAt, durable: true };
        let retryAt = null;
        const incompleteStages = [];
        const coverage = [];
        try {
            for (let block = 0; block < 36; block++) {
                const result = await runStage(triggeredBy, { ...options, batchMode: scope === 'weekly' ? 'refresh' : 'resume' });
                retryAt = result.sourceRetryAt || retryAt;
                const stage = result.stats.pipelineStage;
                if (result.nextStage !== stage) {
                    const stages = [...Object.values(result.stats.sources), ...Object.values(result.stats.steps)];
                    for (const entry of Object.values(result.stats.sources)) {
                        const { discovered, saved, unavailable, failed, unresolved, deferred, cached, past, nonCycling, outsideYears } = entry.coverage || {};
                        const { processed, created, updated, merged, quarantined, editionAliases, unclassified, dateRevisions } = entry.metrics || {};
                        coverage.push({ stage, ...(entry.status === 'skipped' && {skippedUntil:entry.retryAt}), discovered, saved: saved ?? processed, created, updated, merged, quarantined,
                            editionAliases, unclassified, dateRevisions, unavailable, failed, unresolved, deferred, cached, past, nonCycling, outsideYears });
                    }
                    const incomplete = stages.find(entry => entry.status === 'error');
                    if (incomplete) {
                        incompleteStages.push({ stage, httpStatus: incomplete.httpStatus, retryAt: incomplete.retryAt });
                    }
                }
                if (!result.nextStage) return { runId, scope, success: result.success, retryAt, incompleteStages, coverage };
                options = {
                    ...options, startLogged: true, pipelineStage: result.nextStage, years: result.years,
                    attempt: result.nextAttempt, hadErrors: result.hadErrors,
                    sourceContinuation: result.sourceContinuation,
                };
            }
            throw new Error('Limite de etapas da sincronização excedido.');
        } catch (error) {
            await logError('SCRAPER', 'Falha crítica no processo de sincronização.', {
                event: 'run-complete', status: 'error', pipelineStage: options.pipelineStage,
                error: String(error.message || error), startedAt, completedAt: new Date(now()).toISOString(),
            });
            throw error;
        }
    });
}

// PostgreSQL retains the source cooldown even if a job is cancelled.
// Wait only within the job's budget, and never hold the scraper lease while waiting.
export async function runScraperJob(scope, {
    now = Date.now, wait = sleep, retryWaitBudgetMs = 120 * 60 * 1000,
} = {}) {
    if (!['weekly', 'fpc', 'organizers', 'stopandgo'].includes(scope)) {
        throw new Error('Escolhe weekly, fpc, organizers ou stopandgo.');
    }

    const retryDeadline = now() + retryWaitBudgetMs;
    const initial = await collect(scope, 'GITHUB_ACTIONS', now);
    const retries = [];
    let retryAt = initial.retryAt;
    for (let attempt = 0; retryAt && attempt < MAX_AUTOMATIC_RETRIES; attempt++) {
        const due = Date.parse(retryAt) + RETRY_DELAY_MS;
        if (due > retryDeadline) break;
        const delay = due - now();
        if (delay > 0) await wait(delay);
        const result = await collect('stopandgo', 'RETOMA_AUTOMATICA_STOPANDGO', now);
        retries.push(result);
        retryAt = result.retryAt;
    }

    return { initial, retries, retryAt };
}
