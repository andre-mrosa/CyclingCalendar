import { stopAndGoGate } from '../app/lib/scrapers/stopandgoSchedule.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseScraperStatus, readLogDetails } from '../app/lib/admin/scraperStatus.js';
import { saveOrMergeEvent } from '../app/lib/merging/eventMerger.js';
import { AsyncLocalStorage } from 'node:async_hooks';

const base = Date.parse('2026-08-31T10:48:59Z');
let sequence = 0;
const row = (seconds, message, details, level = 'INFO') => ({
    id: `log-${sequence++}`, createdAt: new Date(base + seconds * 1000),
    source: 'SCRAPER', message, details: details === undefined ? null : JSON.stringify(details), level
});
const start = (runId) => row(0, 'Iniciada sincronização global [Sincronização Rápida Ativa (2026, 2027)]', runId ? { runId, event: 'run-start', years: ['2026', '2027'] } : undefined);
const finish = (seconds, details) => row(seconds, 'Sincronização global concluída em 100s.', details);
const parse = (startLog, logs, seconds = 120, extra = {}) => parseScraperStatus({ startLog, logs, now: base + seconds * 1000, ...extra });

test('unknown run and missing source counts are null, never fabricated zeroes', () => {
    const result = parse(null, []);
    assert.equal(result.lastRun, null);
    assert.equal(result.isRunning, false);
    for (const source of Object.values(result.sources)) {
        assert.equal(source.count, null);
        assert.equal(source.status, 'idle');
    }
    assert.deepEqual(result.logs, []);
});

test('a source continuing with candidate errors retains coverage and the active stage label',()=>{
 const runId='continuing-with-warnings',startLog=row(0,'Iniciada sincronização stopandgo',{event:'run-start',runId,scope:'stopandgo',years:['2026','2027']});
 const coverage={discovered:379,saved:15,past:39,nonCycling:147,outsideYears:35,failed:4,unresolved:139};
 const logs=[row(10,'Stop and Go: início.',{event:'stage-start',runId,sourceId:'stopandgo',status:'running'}),row(15,'Stop and Go: página inválida',{runId,sourceId:'stopandgo'},'ERROR'),row(20,'Stop and Go: a continuar',{event:'stage-progress',runId,sourceId:'stopandgo',status:'error',coverage,metrics:{processed:15,updated:15,created:0,merged:0,quarantined:0}}),row(21,'Stop and Go: início.',{event:'stage-start',runId,sourceId:'stopandgo',status:'error'})];
 const result=parse(startLog,logs,30);assert.equal(result.isRunning,true);assert.equal(result.activeStep,1);assert.equal(result.activeStepLabel,'Stop & Go');assert.equal(result.sources.stopandgo.coverage.discovered,379);assert.equal(result.sources.stopandgo.coverage.unresolved,139);assert.equal(result.sources.stopandgo.status,'error');
 const continued=parse(startLog,[...logs,row(25,'Etapa stopandgo concluída em 10s.',{event:'pipeline-stage-done',runId,sources:{stopandgo:{status:'error',duration:'120.0s',coverage}}})],30);assert.equal(continued.sources.stopandgo.duration,'120.0s');
});

test('legacy overlapping 375 + 375 FPC summaries count once per year', () => {
    const logs = [
        row(-24, 'Iniciada sincronização global'),
        row(54, 'Sincronização FPC 2026 concluída (375 eventos processados)'),
        row(76, 'Sincronização FPC 2026 concluída (375 eventos processados)'),
        row(80, 'Sincronização FPC 2027 concluída (0 eventos processados)'),
        row(81, 'Sincronização FPC 2027 concluída (0 eventos processados)'),
        row(82, 'Outra fonte concluída (900 eventos processados)'),
        finish(100, {})
    ];
    const result = parse(start(), logs.reverse());
    assert.equal(result.sources.fpc.count, 375);
    assert.equal(result.sources.fpc.metrics.created, null);
    assert.equal(result.scope, 'legacy-time-window');
    assert.match(result.sources.fpc.message, /não necessariamente novos/);
});

test('completion fpcEvents is authoritative, including zero and older-than-90m runs', () => {
    const completionLog = finish(100, { fpcEvents: { 2026: 375, 2027: 0 }, yearsScraped: ['2026', '2027'] });
    const result = parse(start(), [row(60, 'Sincronização FPC 2026 concluída (750 eventos processados)')], 86400, { completionLog });
    assert.equal(result.sources.fpc.count, 375);
    assert.equal(result.lastRun.status, 'success');
    assert.equal(result.lastRun.completedAt, completionLog.createdAt.toISOString());
    assert.equal(result.elapsedSeconds, 100);
    const emptySeason = parse(start(), [finish(100, { fpcEvents: { 2026: 0, 2027: 0 } })]);
    assert.equal(emptySeason.sources.fpc.count, 0);
});

test('strict run IDs exclude concurrent starts, foreign completions and unscoped logs', () => {
    const result = parse(start('second'), [
        row(3, 'Iniciada sincronização global', { runId: 'first' }),
        row(20, 'Sincronização FPC 2026 concluída (750 eventos processados)', { runId: 'first' }),
        row(30, 'Sincronização FPC 2026 concluída (900 eventos processados)'),
        finish(50, { runId: 'first', fpcEvents: { 2026: 750 } }),
        finish(100, { runId: 'second', fpcEvents: { 2026: 375, 2027: 0 } }),
        row(110, 'FPC: erro tardio', { runId: 'second' }, 'ERROR')
    ]);
    assert.equal(result.sources.fpc.count, 375);
    assert.equal(result.lastRun.runId, 'second');
    assert.equal(result.lastRun.status, 'success');
    assert.ok(result.logs.every(log => readLogDetails(log).runId === 'second'));
    assert.equal(result.logs.length, 2);
});

test('foreign completion cannot stop a currently active scoped run', () => {
    const result = parse(start('a'), [finish(100, { runId: 'b', fpcEvents: { 2026: 100 } })]);
    assert.equal(result.isRunning, true);
    assert.equal(result.lastRun, null);
    assert.equal(result.sources.fpc.count, null);
});

test('modern manual start remains visible as running after a dashboard reload', () => {
    const modernStart = row(0, 'Iniciada sincronização manual [Sincronização Rápida Ativa (2026, 2027)]', {
        runId: 'manual-run', event: 'run-start', status: 'queued', scope: 'manual', years: ['2026', '2027']
    });
    const result = parse(modernStart, [], 2);
    assert.equal(result.isRunning, true);
    assert.equal(result.runId, 'manual-run');
    assert.deepEqual(result.years, ['2026', '2027']);
});

test('source/year snapshots and repeated persisted rows never double-count', () => {
    const year = row(20, 'FPC 2026', { runId: 'a', sourceId: 'fpc', year: '2026', event: 'source-year-complete', processed: 375, status: 'done' });
    const logs = [year, year, row(22, 'FPC 2027', { runId: 'a', sourceId: 'fpc', year: '2027', event: 'source-year-complete', processed: 0, status: 'done' })];
    assert.equal(parse(start('a'), logs).sources.fpc.count, 375);
});

test('authoritative completion count also replaces an earlier progress processed metric', () => {
    const result = parse(start('a'), [row(10, 'FPC progress', { runId: 'a', sourceId: 'fpc', event: 'stage-progress', metrics: { processed: 25, updated: 25 } }),
        finish(100, { runId: 'a', fpcEvents: { 2026: 375, 2027: 0 }, errors: [null] })]);
    assert.equal(result.sources.fpc.metrics.processed, 375);
    assert.equal(result.sources.fpc.metrics.updated, null);
});

test('durable FPC seasons retain the action breakdown when the following season is empty', () => {
    const metrics = {processed:17,created:2,updated:12,merged:3,quarantined:0};
    const year = row(20,'FPC 2026',{runId:'a',sourceId:'fpc',year:'2026',event:'source-year-complete',processed:17,metrics,status:'done'});
    const emptyMetrics = {processed:0,created:0,updated:0,merged:0,quarantined:0};
    const result = parse(start('a'), [year,year,
        row(21,'FPC 2026',{runId:'a',sourceId:'fpc',year:'2026',event:'stage-complete',duration:'12.3s',metrics,status:'done'}),
        row(30,'FPC 2027',{runId:'a',sourceId:'fpc',year:'2027',event:'source-year-complete',processed:0,metrics:emptyMetrics,status:'done'}),
        row(31,'FPC 2027',{runId:'a',sourceId:'fpc',year:'2027',event:'stage-complete',duration:'2.2s',metrics:emptyMetrics,status:'done'}),
        finish(100,{runId:'a',event:'run-complete',status:'success',sources:{},fpcEvents:{}}),
    ]);
    assert.deepEqual(result.sources.fpc.metrics,metrics);
    assert.equal(result.sources.fpc.count,17);
    assert.equal(result.sources.fpc.duration,'14.5s');
});

test('structured completion alone restores stages, metrics and partial outcomes', () => {
    const fpcMetrics = { processed: 375, created: 10, updated: 350, merged: 10, quarantined: 5 };
    const result = parse(start('a'), [finish(100, {
        runId: 'a', status: 'partial', yearsScraped: ['2026', '2027'], fpcEvents: { 2026: 375, 2027: 0 },
        sources: { fpc: { status: 'done', count: 375, duration: '70s', metrics: fpcMetrics },
            cabreira: { status: 'error', count: 3, message: 'HTTP 503' }, stopandgo: { status: 'done', count: 20 },
            recordepessoal: { status: 'done', count: 0 }, apedalar: { status: 'done', count: 0 } },
        steps: { translation: { status: 'error', count: null, message: 'offline' } },
        errors: ['Cabreira: HTTP 503', 'Translation error: offline']
    })]);
    assert.equal(result.lastRun.status, 'partial');
    assert.equal(result.sources.cabreira.status, 'error');
    assert.equal(result.steps.translation.status, 'error');
    assert.equal(result.steps.finalize.status, 'idle');
    assert.deepEqual(result.sources.fpc.metrics, fpcMetrics);
    assert.equal(result.stepDurations[1], '70s');
    assert.equal(result.metrics.processed, 398);
    assert.equal(result.metrics.created, null);
});

test('logged partial errors survive later success text and completion stats', () => {
    const result = parse(start(), [
        row(10, 'Erro durante o scraping da Cabreira Solutions: HTTP 503', undefined, 'ERROR'),
        row(15, 'Cabreira: sincronização concluída com sucesso em 5s.'),
        row(30, 'Classificações.net: a cruzar resultados'),
        finish(100, { fpcEvents: { 2026: 375 }, errors: ['FPC 2027: timeout'] })
    ]);
    assert.equal(result.lastRun.status, 'partial');
    assert.equal(result.sources.fpc.status, 'error');
    assert.equal(result.sources.cabreira.status, 'error');
    assert.equal(result.sources.stopandgo.status, 'idle');
    assert.equal(result.sources.stopandgo.count, null);
});

test('critical completion is error and never marks unfinished sources done', () => {
    const result = parse(start(), [row(2, 'FPC: a consultar calendários'), row(5, 'Falha crítica na sincronização', undefined, 'ERROR')]);
    assert.equal(result.lastRun.status, 'error');
    assert.equal(result.sources.fpc.status, 'error');
    assert.equal(result.sources.cabreira.status, 'idle');
});

test('stale activity means possibly interrupted, without a completion time or exact resume claim', () => {
    const result = parse(start(), [row(5, 'FPC: a consultar calendários')], 86400);
    assert.equal(result.lastRun.status, 'interrupted');
    assert.equal(result.lastRun.completedAt, null);
    assert.equal(result.sources.fpc.status, 'error');
    assert.match(result.message, /possivelmente interrompida/);
    assert.doesNotMatch(result.message, /exatamente|de onde ficou/);
});

test('malformed details fall back to named legacy logs and chronological latest counts', () => {
    const broken = { ...finish(100), details: '{"fpcEvents":' };
    const result = parse(start(), [broken, row(60, 'Sincronização FPC 2026 concluída (375 eventos processados)'), row(30, 'Sincronização FPC 2026 concluída (300 eventos processados)')]);
    assert.equal(result.sources.fpc.count, 375);
    assert.deepEqual(readLogDetails(broken), {});
});

test('legacy scope never includes a later run or a previous completion within two seconds', () => {
    const result = parse(start(), [finish(-1, { fpcEvents: { 2026: 999 } }), row(10, 'Iniciada sincronização global'), finish(20, { fpcEvents: { 2026: 750 } })]);
    assert.equal(result.lastRun.status, 'interrupted');
    assert.equal(result.sources.fpc.count, null);
});

test('legacy progress correctly recognizes source finishes without marking next stages done', () => {
    const result = parse(start(), [row(10, 'Stop and Go: a consultar provas de BTT e Ciclismo...'), row(11, 'FPC: 1/2 épocas sincronizadas em 4.0s.'), row(20, 'Tradução: a verificar provas pendentes de tradução...')]);
    assert.equal(result.sources.stopandgo.status, 'running');
    assert.equal(result.sources.fpc.status, 'error');
    assert.equal(result.steps.translation.status, 'running');
    assert.equal(result.steps.finalize.status, 'idle');
});

// Substitute only module boundaries. Tests never connect to a database, invoke
// a real scraper or acquire a real lease.
async function isolatedModule(relativePath, dependencies) {
    const key = `scraperStatusTest${sequence++}`;
    globalThis[key] = dependencies;
    const original = await readFile(new URL(relativePath, import.meta.url), 'utf8');
    const source = `const { ${Object.keys(dependencies).join(', ')} } = globalThis[${JSON.stringify(key)}];\n` + original.replace(/^import .*;\r?$/gm, '');
    try { return await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`); }
    finally { delete globalThis[key]; }
}

const loggerDb = { systemLog: {
    create: async () => { throw new Error('Unexpected log write'); },
    deleteMany: async () => { throw new Error('Unexpected cleanup'); }
} };
const { withScraperLogContext, logInfo, logError, cleanOldLogs } = await isolatedModule('../app/lib/logger.js', { prisma: loggerDb, AsyncLocalStorage });

test('API queries old start separately, scopes logs and fetches completion outside bounded history', async () => {
    const startLog = start('api-run');
    const completionLog = finish(100, { runId: 'api-run', fpcEvents: { 2026: 375, 2027: 0 } });
    const calls = [];
    const db = { systemLog: {
        findFirst: async query => { calls.push(query); return calls.length === 1 ? startLog : completionLog; },
        findMany: async query => { calls.push(query); return []; }
    } };
    const route = await isolatedModule('../app/api/admin/scraper-status/route.js', {
        prisma: db, requireAdmin: async () => ({ authorized: true }), parseScraperStatus, readLogDetails
    });
    const result = await (await route.GET()).json();
    assert.equal(calls[0].where.createdAt, undefined);
    assert.ok(calls[0].where.OR.some(condition => condition.message?.contains === 'Iniciada sincronização'));
    assert.equal(calls[1].where.details.contains, 'api-run');
    assert.equal(calls[2].where.source, undefined); // helper errors share the run ID
    assert.equal(calls[2].take, 300);
    assert.equal(calls[2].where.createdAt.lte, completionLog.createdAt);
    assert.equal(result.lastRun.sources.fpc.count, 375);
});

test('API authorizes before reading logs', async () => {
    const route = await isolatedModule('../app/api/admin/scraper-status/route.js', {
        prisma: {}, requireAdmin: async () => ({ authorized: false, status: 403, error: 'Forbidden' }), parseScraperStatus, readLogDetails
    });
    assert.equal((await route.GET()).status, 403);
});





function captureLogs(t) {
    const logs = [];
    t.mock.method(loggerDb.systemLog, 'create', async ({ data }) => { const log = { ...data, id: `captured-${sequence++}`, createdAt: new Date() }; logs.push(log); return log; });
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    return logs;
}

test('AsyncLocalStorage scopes overlapping runs and source/year errors without leaking context', async t => {
    const logs = captureLogs(t);
    const errors = [];
    await Promise.all(['a', 'b'].map(runId => withScraperLogContext({ runId, onError: error => errors.push({ runId, ...error }) }, async () => {
        await withScraperLogContext({ sourceId: 'fpc', year: '2026' }, async () => {
            await Promise.resolve();
            await logInfo('SCRAPER', 'Sincronização FPC 2026 concluída (375 eventos processados)');
            await logError('SCRAPER', 'failure', new Error('network'));
        });
        await logInfo('SCRAPER', 'global completion');
    })));
    await logInfo('SCRAPER', 'outside');
    assert.equal(errors.length, 2);
    for (const runId of ['a', 'b']) {
        const scoped = logs.filter(log => readLogDetails(log).runId === runId);
        assert.equal(scoped.length, 3);
        assert.equal(readLogDetails(scoped[0]).sourceId, 'fpc');
        assert.equal(readLogDetails(scoped[1]).year, '2026');
        assert.equal(readLogDetails(scoped[2]).sourceId, undefined);
    }
    assert.equal(readLogDetails(logs.at(-1)).runId, undefined);
});

test('cleanup always excludes the active lease even with days=0', async t => {
    let query;
    t.mock.method(loggerDb.systemLog, 'deleteMany', async input => { query = input; return { count: 4 }; });
    assert.equal(await cleanOldLogs(0), 4);
    assert.equal(query.where.id.not.startsWith, 'operational-');
});

test('oversized diagnostics keep valid JSON and run attribution', async t => {
    const logs = captureLogs(t);
    await withScraperLogContext({ runId: 'large', sourceId: 'fpc', year: '2026' }, () => logError('SCRAPER', 'failure', { stack: 'x'.repeat(60000) }));
    assert.equal(readLogDetails(logs[0]).runId, 'large');
    assert.equal(readLogDetails(logs[0]).detailsTruncated, true);
    assert.ok(logs[0].details.length < 50000);
});

test('save metrics report every outcome once and never report rejected writes', async () => {
    const event = { id: 'new', title: 'Gran Fondo Test', date: '12 JUL 2026', sortDate: new Date('2026-07-12'), source: 'FPC', link: 'https://www.fpciclismo.pt/calendario/teste' };
    for (const action of ['created', 'updated', 'merged', 'quarantined']) {
        const outcomes = [];
        const existing = { ...event, id: action === 'merged' ? 'other' : 'new', source: action === 'quarantined' ? 'Quarentena' : 'FPC' };
        const db = { municipality: { findMany: async () => [] }, locationCache: { findUnique: async () => ({ lat: 0 }) }, event: {
            findUnique: async () => ['updated', 'quarantined'].includes(action) ? existing : null,
            findMany: async () => action === 'merged' ? [existing] : [],
            update: async ({ data }) => ({ ...existing, ...data }),
            create: async ({ data }) => data
        } };
        assert.equal((await saveOrMergeEvent(db, event, { onResult: result => outcomes.push(result.action) })).action, action);
        assert.deepEqual(outcomes, [action]);
    }
    let reported = false;
    const db = { municipality: { findMany: async () => [] }, locationCache: { findUnique: async () => ({ lat: 0 }) }, event: { findUnique: async () => null, findMany: async () => [], create: async () => { throw new Error('write failed'); } } };
    await assert.rejects(saveOrMergeEvent(db, event, { onResult: () => { reported = true; } }), /write failed/);
    assert.equal(reported, false);
    db.event.create = async ({ data }) => data;
    assert.equal((await saveOrMergeEvent(db, event, { onResult: () => { throw new Error('telemetry'); } })).action, 'created');
});

test('scraper persistence drops descriptions, posters, routes, prices and other rich fields', async () => {
    let saved;
    const db = { event: {
        findUnique: async () => null,
        findMany: async () => [],
        create: async ({ data }) => { saved = data; return data; },
    } };
    await saveOrMergeEvent(db, {
        id: 'minimal-race', title: 'Passeio de Teste', date: '12 JUL 2026',
        sortDate: '2026-07-12T00:00:00Z', details: 'Viseu | texto adicional',
        source: 'Apedalar', link: 'https://apedalar.pt/eventos/teste',
        description: 'Descrição copiada', programa: 'Programa copiado',
        image: 'https://apedalar.pt/cartaz.jpg', gpxData: 'track', prices: '20 €',
    }, { verifiedSource: 'Apedalar' });
    assert.deepEqual(Object.keys(saved).sort(), [
        'date', 'details', 'distrito', 'id', 'lastVerifiedAt', 'lastVerifiedSource',
        'link', 'regiao', 'sortDate', 'source', 'title', 'tag', 'ambito',
    ].sort());
    assert.equal(saved.details, 'Viseu');
});

async function pipelineFixture(overrides = {}) {
    return isolatedModule('../app/lib/scrapers/unifiedPipeline.js', {
        assertContentProcessingApproved: () => {},
        stopAndGoGate, randomUUID: () => 'fixture-run', withScraperLogContext, logInfo, logError,
        revalidateTag: () => {},
        withScraperLock: work => work(),
        scrapeFPC: async (_year, { onResult }) => { await onResult({ action: 'updated' }); return 1; },
        scrapeCabreira: async (_year, { onResult }) => { await onResult({ action: 'created' }); return 1; },
        scrapeStopAndGo: async ({ onResult }) => { await onResult({ action: 'quarantined' }); return 1; },
        scrapeRecordePessoal: async () => 0, scrapeApedalar: async () => 0,
        validateCalendarTranslations: () => ({ success:true, validatedLanguages:4, validatedLabels:508 }),
        prisma: { event: { findMany: async () => [], count: async () => 0 } },
        isSameEvent: () => false, mergeEventRecords: () => ({}), ...overrides
    });
}

async function runPipelinePlan(pipeline, options = {}) {
    let pipelineStage;
    let attempt = 1;
    let hadErrors = false;
    let result;
    for (let invocation = 0; invocation < 30; invocation++) {
        result = await pipeline.runUnifiedScrapingPipeline('TEST', {
            fullHistorical: false, scope: 'manual', runId: 'fixture-run',
            ...options, pipelineStage, attempt, hadErrors
        });
        if (!result.nextStage) return result;
        pipelineStage = result.nextStage;
        attempt = result.nextAttempt;
        hadErrors = result.hadErrors;
    }
    throw new Error('O plano de teste não terminou');
}

test('an active cooldown skips only Stop and Go, retaining the retry time without a scraper failure',async t=>{
    captureLogs(t);
    const retryAt=new Date(Date.now()+3600000).toISOString();
    const pipeline=await pipelineFixture({
        prisma:{systemLog:{findUnique:async()=>({details:JSON.stringify({status:403,retryAt})})}},
        scrapeStopAndGo:async()=>assert.fail('blocked source was contacted'),
    });
    const result=await pipeline.runUnifiedScrapingPipeline('TEST',{pipelineStage:'stopandgo',scope:'weekly'});
    assert.equal(result.nextStage,'recordepessoal');
    assert.equal(result.hadErrors,false);
    assert.equal(result.stats.sources.stopandgo.status,'skipped');
    assert.equal(result.stats.sources.stopandgo.retryAt,retryAt);
    assert.equal(result.sourceRetryAt,null);
});

test('bounded Stop and Go blocks retain metrics, progress and quality scope until completion',async t=>{
    const logs=captureLogs(t);let invocation=0,qualityCalls=0,qualityStart;
    const pipeline=await pipelineFixture({
        prisma:{sourceQualitySnapshot:{},event:{}},
        recordSourceQuality:async options=>{qualityCalls++;qualityStart=options.startedAt;},
        scrapeStopAndGo:async({onResult,onCoverage,progress})=>{
            invocation++;
            if(invocation===1){assert.equal(progress,undefined);await onResult({action:'updated'});onCoverage({discovered:2,saved:1,unresolved:1});return {continuation:{urls:['one','two'],nextIndex:1,outcomes:[['one','saved'],['two',null]]}};}
            assert.equal(progress.nextIndex,1);await onResult({action:'created'});onCoverage({discovered:2,saved:2,unresolved:0});return 1;
        },
    });
    const first=await pipeline.runUnifiedScrapingPipeline('TEST',{pipelineStage:'stopandgo',scope:'daily'});
    assert.equal(first.nextStage,'stopandgo');assert.equal(first.stats.sources.stopandgo.status,'running');assert.equal(first.sourceContinuation.metrics.processed,1);assert.equal(first.hadErrors,false);assert.equal(qualityCalls,0);
    assert.ok(logs.some(log=>readLogDetails(log).event==='stage-progress'));
    const second=await pipeline.runUnifiedScrapingPipeline('TEST',{pipelineStage:'stopandgo',scope:'daily',sourceContinuation:first.sourceContinuation});
    assert.equal(second.nextStage,'recordepessoal');assert.equal(second.sourceContinuation,null);assert.equal(second.stats.sources.stopandgo.status,'done');assert.equal(second.stats.sources.stopandgo.metrics.processed,2);assert.equal(second.stats.sources.stopandgo.metrics.updated,1);assert.equal(second.stats.sources.stopandgo.metrics.created,1);assert.equal(qualityCalls,1);assert.equal(qualityStart.toISOString(),first.sourceContinuation.startedAt);
});
test('a failed page in an earlier Stop and Go block remains partial after its continuation',async()=>{
    const pipeline=await pipelineFixture({scrapeStopAndGo:async()=>0});
    const result=await pipeline.runUnifiedScrapingPipeline('TEST',{pipelineStage:'stopandgo',scope:'daily',sourceContinuation:{metrics:{processed:1,updated:1},hadErrors:true,errorMessage:'Página não reconhecida',startedAt:'2026-11-04T12:00:00Z'}});
    assert.equal(result.stats.sources.stopandgo.status,'error');assert.equal(result.hadErrors,true);assert.equal(result.nextStage,'recordepessoal');assert.equal(result.stats.sources.stopandgo.message,'Página não reconhecida');
});

test('daily and weekly plans isolate FPC into one bounded stage per season', async () => {
    const pipeline = await pipelineFixture();
    assert.deepEqual(pipeline.getPipelineStages('daily', ['2026', '2027']), ['fpc-2026', 'fpc-2027', 'cabreira', 'stopandgo', 'recordepessoal', 'apedalar', 'translation', 'finalize']);
    assert.deepEqual(pipeline.getPipelineStages('fpc', ['2026', '2027']), ['fpc-2026', 'fpc-2027', 'finalize']);
    assert.deepEqual(pipeline.getPipelineStages('weekly', ['2026', '2027']), ['fpc-2026', 'fpc-2027', 'cabreira', 'stopandgo', 'recordepessoal', 'apedalar', 'translation', 'finalize']);
});

test('a durable stage retains its saved seasons across a calendar-year boundary', async () => {
    let seen;
    const pipeline=await pipelineFixture({scrapeFPC:async year=>{seen=year;return 0;}});
    const result=await pipeline.runUnifiedScrapingPipeline('TEST',{scope:'daily',years:['2030','2031'],pipelineStage:'fpc-2030'});
    assert.equal(seen,'2030');assert.deepEqual(result.years,['2030','2031']);assert.equal(result.nextStage,'fpc-2031');
});

test('a discovered but unread source is partial without immediately refetching the whole source',async()=>{
    const pipeline=await pipelineFixture({scrapeCabreira:async(_year,{onCoverage})=>{
        onCoverage({discovered:2,saved:0,failed:2,unresolved:0});await logError('SCRAPER','Cabreira: datas não reconhecidas');
    }});
    const result=await pipeline.runUnifiedScrapingPipeline('TEST',{scope:'daily',pipelineStage:'cabreira'});
    assert.equal(result.nextStage,'stopandgo');assert.equal(result.hadErrors,true);assert.equal(result.stats.sources.cabreira.coverage.failed,2);
});



test('pipeline leases every bounded stage and publishes complete metrics', async t => {
    const logs = captureLogs(t);
    let locks = 0;
    const pipeline = await pipelineFixture({ withScraperLock: async work => { locks++; if (locks === 1) assert.equal(logs.length, 0); return work(); } });
    const result = await runPipelinePlan(pipeline);
    assert.equal(locks, 8);
    assert.equal(result.success, true);
    const summary = readLogDetails(logs.at(-1));
    assert.equal(summary.status, 'success');
    assert.equal(logs.filter(log => readLogDetails(log).sourceId === 'fpc' && readLogDetails(log).event === 'source-year-complete').length, 2);
    assert.ok(logs.some(log => readLogDetails(log).sources?.cabreira?.metrics?.created === 1));
    assert.ok(logs.some(log => readLogDetails(log).sources?.stopandgo?.metrics?.quarantined === 1));
    assert.ok(logs.every(log => readLogDetails(log).runId === 'fixture-run'));
    assert.ok(logs.some(log => readLogDetails(log).year));
    const status = parseScraperStatus({ startLog: logs[0], completionLog: logs.at(-1), now: Date.now(), logs });
    assert.equal(status.lastRun.status, 'success');
    assert.equal(status.sources.fpc.count, 2);
});

test('pipeline cannot label swallowed/logged source and enrichment errors as success', async t => {
    const logs = captureLogs(t);
    const pipeline = await pipelineFixture({
        scrapeCabreira: async () => { await logError('SCRAPER', 'Cabreira: event failed'); return 0; },
        validateCalendarTranslations: () => { throw new Error('Tradução: etiqueta em falta'); },
    });
    const result = await runPipelinePlan(pipeline);
    assert.equal(result.success, false);
    const summary = readLogDetails(logs.at(-1));
    assert.equal(summary.status, 'partial');
    assert.ok(logs.some(log => readLogDetails(log).sources?.cabreira?.status === 'error'));
    assert.ok(logs.some(log => readLogDetails(log).steps?.translation?.status === 'error'));
    assert.equal(summary.steps.finalize.status, 'done');
});

test('lock conflict propagates without writing a phantom start', async t => {
    const logs = captureLogs(t);
    const conflict = Object.assign(new Error('running'), { code: 'SCRAPER_ALREADY_RUNNING' });
    const pipeline = await pipelineFixture({ withScraperLock: async () => { throw conflict; } });
    await assert.rejects(pipeline.runUnifiedScrapingPipeline(), error => error === conflict);
    assert.equal(logs.length, 0);
});

test('access refusal advances past the source without immediately retrying it', async t => {
    captureLogs(t);
    let calls=0;
    const pipeline=await pipelineFixture({scrapeCabreira:async()=>{calls++;throw Object.assign(new Error('HTTP 429'),{retryable:false});}});
    const result=await runPipelinePlan(pipeline,{scope:'daily'});
    assert.equal(calls,1);assert.equal(result.success,false);
});

test('Stop and Go refusal exposes the cooldown without triggering an automatic retry', async t => {
    captureLogs(t);
    const retryAt = '2026-12-02T15:00:30.437Z';
    const pipeline = await pipelineFixture({
        scrapeStopAndGo: async () => {
            throw Object.assign(new Error('HTTP 403'), { retryable: false, status: 403, retryAt });
        },
    });
    const result = await pipeline.runUnifiedScrapingPipeline('TEST', { scope: 'weekly', pipelineStage: 'stopandgo' });
    assert.equal(result.stats.sources.stopandgo.httpStatus, 403);
    assert.equal(result.stats.sources.stopandgo.retryAt, retryAt);
    assert.equal(result.sourceRetryAt, null);
    assert.equal(result.nextStage, 'recordepessoal');
});

test('a partial source does not repeat all successful pages after one item fails', async t => {
    captureLogs(t);
    let calls=0;
    const pipeline=await pipelineFixture({scrapeCabreira:async(_year,{onResult})=>{calls++;await onResult({action:'updated'});await logError('SCRAPER','One page failed');return 1;}});
    const result=await runPipelinePlan(pipeline,{scope:'daily'});
    assert.equal(calls,1);assert.equal(result.success,false);
});

test('finalization only counts rows and does not merge existing imported content', async t => {
    captureLogs(t);
    let counts = 0;
    const pipeline = await pipelineFixture({ prisma: { event: { count: async () => { counts++; return 17; } } } });
    const result = await pipeline.runUnifiedScrapingPipeline('TEST', { fullHistorical: false, scope: 'daily', pipelineStage: 'finalize' });
    assert.equal(result.success, true);
    assert.equal(counts, 1);
});

test('failed final count reports partial', async t => {
    const logs = captureLogs(t);
    const pipeline = await pipelineFixture({
        prisma: { event: { count: async () => { throw new Error('database unavailable'); } } }
    });
    const result = await pipeline.runUnifiedScrapingPipeline('TEST', { fullHistorical: false, scope: 'daily', pipelineStage: 'finalize' });
    assert.equal(result.success, false);
    assert.equal(readLogDetails(logs.at(-1)).steps.finalize.status, 'error');
});







test('durable workflow carries stage checkpoints and retry state without self HTTP requests', async t => {
    t.mock.method(globalThis, 'fetch', () => { throw new Error('Self HTTP is forbidden'); });
    const seen = [];
    const workflow = await isolatedModule('../app/workflows/calendarSync.js', {
        executeCalendarStage: async options => {
            seen.push(options);
            return { success: true, nextStage: seen.length === 1 ? 'finalize' : null, years: ['2026'], nextAttempt: 2, hadErrors: true, fullHistorical: false, sourceContinuation:seen.length===1?{nextIndex:60,urls:['fixture']}:null };
        }, recordCalendarFailure: async () => { throw new Error('Unexpected failure'); }
    });
    assert.deepEqual(await workflow.calendarSyncWorkflow({ runId: 'r', pipelineStage: 'fpc-2026' }), { success: true, runId: 'r' });
    assert.equal(seen.length, 2);
    assert.equal(seen[1].pipelineStage, 'finalize');
    assert.equal(seen[1].attempt, 2);
    assert.equal(seen[1].hadErrors, true);
    assert.deepEqual(seen[1].sourceContinuation,{nextIndex:60,urls:['fixture']});
});

test('durable workflow terminates corrupt plans and records terminal step failures', async () => {
    let failures = [];
    let count = 0;
    const workflow = await isolatedModule('../app/workflows/calendarSync.js', {
        executeCalendarStage: async () => { count++; return { nextStage: 'loop' }; },
        recordCalendarFailure: async (...args) => failures.push(args)
    });
    await assert.rejects(workflow.calendarSyncWorkflow({ runId: 'r' }), /Limite de etapas/);
    assert.equal(count, 36);
    assert.equal(failures[0][0], 'r');
});

test('resume queues only the pending checkpoint and refuses an already active workflow', async () => {
    let queued;
    let active = false;
    const startSync = await isolatedModule('../app/lib/scrapers/startSync.js', {
        randomUUID: () => 'new-run', start: async (_workflow, args) => { queued = args[0]; return { runId: 'workflow-id' }; },
        getRun: () => ({ status: Promise.resolve('running') }), calendarSyncWorkflow: () => {},
        withScraperLock: work => work(), withScraperLogContext: (_ctx, work) => work(),
        logInfo: async () => ({ id: 'log' }), logError: async () => {},
        getPipelineStages: () => ['fpc-2026', 'finalize'],
        prisma: { systemLog: { findFirst: async ({ where }) => {
            if (where.message === 'Workflow de sincronização agendado.') return active ? { details: JSON.stringify({ workflowId: 'existing' }) } : null;
            if (where.message) return { details: JSON.stringify({ runId: 'old-run' }) };
            return { details: JSON.stringify({ nextStage: 'finalize', scope: 'manual', yearsScraped: ['2026'], mode: 'DAILY_ACTIVE' }) };
        } } }
    });
    const result = await startSync.startCalendarSync({ resume: true });
    assert.equal(result.resumedFrom, 'old-run');
    assert.equal(queued.pipelineStage, 'finalize');
    assert.deepEqual(queued.years, ['2026']);
    queued = null;
    active = true;
    await assert.rejects(startSync.startCalendarSync(), { code: 'SCRAPER_ALREADY_RUNNING' });
    assert.equal(queued, null);
});
