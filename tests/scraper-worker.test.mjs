import assert from 'node:assert/strict';
import test from 'node:test';
import { fixtureModule } from './fixtureModule.mjs';

async function worker(stages) {
    let active = false;
    const calls = [];
    const logs = [];
    const { runScraperJob } = await fixtureModule('../app/lib/scrapers/runScraperJob.js', {
        './unifiedPipeline.js': {
            async withScraperPipeline(runId, work) {
                assert.equal(active, false);
                active = true;
                try {
                    return await work(async (triggeredBy, options) => {
                        calls.push({ runId, triggeredBy, ...options });
                        return {
                            stats: { pipelineStage: options.pipelineStage || options.scope, sources: {}, steps: {} },
                            ...await stages(calls.at(-1), calls.length),
                        };
                    });
                } finally {
                    active = false;
                }
            },
        },
        '../logger.js': { logError: (...args) => logs.push(args) },
    });
    return { runScraperJob, calls, logs, locked: () => active };
}

test('the job summary distinguishes new races from updates and edition aliases', async () => {
    const metrics = {processed:19,created:0,updated:10,merged:9,editionAliases:3,quarantined:0};
    const coverage = {discovered:445,saved:19,past:20,outsideYears:51,deferred:355};
    const external = await worker(() => ({success:true,stats:{pipelineStage:'stopandgo',steps:{},
        sources:{stopandgo:{status:'done',metrics,coverage}}}}));
    const result = await external.runScraperJob('stopandgo');
    const [row] = result.initial.coverage;
    assert.equal(row.created,0);
    assert.equal(row.merged,9);
    assert.equal(row.editionAliases,3);
    assert.equal(row.saved,row.created+row.merged+row.updated+row.quarantined);
    assert.equal(row.discovered,row.saved+row.past+row.outsideYears+row.deferred);
});

test('the external scraper carries continuation, years, and partial status to finalization', async () => {
    const continuation = { nextIndex: 60, urls: ['fixture'] };
    const external = await worker((options, count) => {
        assert.equal(options.scope, 'weekly');
        if (count === 1) return {
            nextStage: 'stopandgo', sourceContinuation: continuation, years: ['2026', '2027'],
            nextAttempt: 1, hadErrors: true,
        };
        assert.equal(options.startLogged, true);
        assert.deepEqual(options.years, ['2026', '2027']);
        assert.equal(options.hadErrors, true);
        return count === 2 ? { nextStage: 'finalize', years: options.years, hadErrors: true } : { success: false };
    });
    const result = await external.runScraperJob('weekly');
    assert.deepEqual(external.calls.map(call => call.pipelineStage), [undefined, 'stopandgo', 'finalize']);
    assert.equal(new Set(external.calls.map(call => call.runId)).size, 1);
    assert.equal(external.calls[1].sourceContinuation, continuation);
    assert.equal(external.calls[2].sourceContinuation, undefined);
    assert.equal(result.initial.success, false);
});

test('Stop and Go waits beyond Retry-After with the lease released and retries only that source', async () => {
    let time = Date.parse('2026-12-01T10:00:00Z');
    const retryAt = '2026-12-01T10:10:00Z';
    const external = await worker((_options, count) => count === 1
        ? { success: false, sourceRetryAt: retryAt } : { success: true });

    const result = await external.runScraperJob('weekly', {
        now: () => time,
        wait: async delay => {
            assert.equal(delay, 11 * 60 * 1000);
            assert.equal(external.locked(), false);
            time += delay;
        },
    });
    assert.equal(result.retryAt, null);
    assert.equal(result.retries.length, 1);
    assert.notEqual(result.initial.runId, result.retries[0].runId);
    assert.deepEqual(external.calls.map(call => call.scope), ['weekly', 'stopandgo']);
});

test('a Retry-After outside the job budget remains visible and triggers no early requests', async () => {
    const retryAt = '2026-12-02T10:00:00Z';
    const external = await worker(() => ({ success: false, sourceRetryAt: retryAt }));
    const result = await external.runScraperJob('stopandgo', {
        now: () => Date.parse('2026-12-01T10:00:00Z'),
        wait: () => assert.fail('Unexpected wait beyond the job budget'),
    });
    assert.equal(result.retryAt, retryAt);
    assert.equal(external.calls.length, 1);
});

test('a refused source remains visible in a partial run without triggering another attempt', async () => {
    const retryAt = '2026-12-02T15:00:30.437Z';
    const external = await worker((_options, count) => count === 1 ? {
        nextStage: 'finalize',
        stats: {
            pipelineStage: 'stopandgo',
            sources: { stopandgo: { status: 'error', httpStatus: 403, retryAt, message: 'Internal details' } },
            steps: {},
        },
    } : { success: false });
    const result = await external.runScraperJob('stopandgo');
    assert.deepEqual(result.initial.incompleteStages, [{ stage: 'stopandgo', httpStatus: 403, retryAt }]);
    assert.equal(result.retries.length, 0);
    assert.equal(result.retryAt, null);
});

test('the external scraper records a terminal failure and releases the lease', async () => {
    const external = await worker(() => { throw new Error('test failure'); });
    await assert.rejects(external.runScraperJob('organizers'), /test failure/);
    assert.equal(external.locked(), false);
    assert.equal(external.logs[0][2].event, 'run-complete');
    assert.equal(external.logs[0][2].status, 'error');
});
