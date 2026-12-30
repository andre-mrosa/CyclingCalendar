import { assertMinimalCollectionEnabled } from '../contentReleasePolicy.js';
import * as cheerio from 'cheerio';
import { structuredVenue } from './structuredVenue.js';
import { prisma } from '../db.js';
import { toTitleCase, getAmbito, getTag } from './utils.js';
import { logInfo, logError } from '../logger.js';
import { saveOrMergeEvent } from '../merging/eventMerger.js';
import { readStopAndGoHeader, stopAndGoEventUrl, stopAndGoWithinYears,stopAndGoEarlyExclusion } from './stopandgoParser.js';
import { fetchStopAndGoCyclingLinks } from './stopandgoListing.js';
import { parseRegistrationDates } from '../../utils/registrationDates.js';
import { detectRaceDate } from '../../utils/detectRaceDate.js';
import { assertSourceAccess } from './sourceAccess.js';
import { createStopAndGoAccess } from './stopandgoAccess.js';
import {fetchSitemapUrls} from './sitemapDiscovery.js';
import { stopAndGoHistory } from './stopandgoPlan.js';
import {createCollectionAudit,settleSourceBatch} from './collectionAudit.js';

const delay = ms => new Promise(res => setTimeout(res, ms));

export const deepScrapeStopAndGo = async (url, existingHtml = null, sourceFetch = createStopAndGoAccess({db:prisma}), header = null) => {
    let opensAt = null, closesAt = null;
    try {
        // The main scraper already downloaded this page: reuse it for deadlines.
        // Standalone callers can still request the page when no HTML is available.
        let html = existingHtml;
        if (html === null) {
            const response = await sourceFetch(url);
            assertSourceAccess(response, 'Stop and Go');
            if (!response.ok) return { opensAt, closesAt };
            html = await response.text();
        }
        const $ = cheerio.load(html);

        const dates = parseRegistrationDates($('body').html(),{source:url});
        opensAt = dates.registrationOpensAt ? new Date(dates.registrationOpensAt) : null;
        closesAt = dates.registrationClosesAt ? new Date(dates.registrationClosesAt) : null;

        const venue = header && structuredVenue($, {...header, details:header.location, source:'Stop and Go', link:url});
        return { opensAt, closesAt, ...(venue && {venue}), ...(dates.temporalEvidence?{temporalEvidence:dates.temporalEvidence}:{}) };
    } catch(e) {
        if (e.retryable === false) throw e;
        return { opensAt: null, closesAt: null };
    }
}

export const scrapeStopAndGo = async (options = {}) => {
    assertMinimalCollectionEnabled("Stop and Go");
    const years = (options.years || [new Date().getUTCFullYear(),new Date().getUTCFullYear()+1]).map(String);
    if(!years.length || years.some(year=>!/^\d{4}$/.test(year)))throw Error('Stop and Go: épocas de recolha inválidas');
    const progress=options.progress;
    const history=await stopAndGoHistory(prisma,years);
    let cached=progress?.cached||0;
    const audit=createCollectionAudit('Stop and Go',{...options,coverageState:progress?.outcomes,
        onCoverage:counts=>options.onCoverage?.({...counts,...(cached ? {cached} : {}),
            ...(options.batchMode === 'resume' ? {backlog:true} : {})})},{logInfo,logError});
    const stageStarted=Date.now();
    const sourceFetch=createStopAndGoAccess({db:prisma,deadline:stageStarted+220000,notBefore:progress?.notBefore||0,
        ...(options.batchMode ? {interval:3000} : {})});
    let processedCount = 0, continuation = null;
    let urlsToScrape;
    try {
        const resumed = !progress && history.resume(options.batchMode, options.recovering);
        if(progress) {
            if(!Array.isArray(progress.urls)||!Number.isInteger(progress.nextIndex)||progress.nextIndex<0||progress.nextIndex>progress.urls.length)throw Error('Stop and Go: estado de continuação inválido');
            urlsToScrape=progress.urls;
        } else if (resumed) {
            audit.discover([...resumed.urls, ...resumed.deferred]);
            for (const url of resumed.deferred) audit.resolve(url,'deferred');
            if (!resumed.urls.length) {
                await logInfo('SCRAPER', 'Stop and Go: fila vazia ou limite diário atingido. Sem pedidos à fonte.');
                return 0;
            }
            await history.reserve(resumed);
            urlsToScrape = resumed.urls;
            await logInfo('SCRAPER', `Stop and Go: retoma de ${resumed.urls.length} páginas, ${resumed.deferred.length} adiadas.`);
        } else {
            await logInfo('SCRAPER', 'Início da sincronização Stop and Go (sitemap.xml + modalidades de ciclismo)');
            let sitemapUrls=new Set();
            try {sitemapUrls=await fetchSitemapUrls('https://stopandgo.net/sitemap.xml',{source:'Stop and Go',fetcher:sourceFetch,eventUrl:stopAndGoEventUrl,onError:error=>logError('SCRAPER',`Stop and Go: ${error.message}`)});}
            catch(error){if(error.retryable===false)throw error;await logError('SCRAPER',`Stop and Go: ${error.message}`);}

            let cyclingListingUrls = new Set();
            try { cyclingListingUrls = await fetchStopAndGoCyclingLinks(sourceFetch,{onError:error=>logError('SCRAPER',error.message)}); }
            catch (error) { if (error.retryable === false) throw error; await logError('SCRAPER', error.message); }

            const CYCLING_TERMS = ['btt', 'gravel', 'downhill', 'cycling', 'bike', 'granfondo', 'grandfondo', 'racenature', 'maratona', 'resistencia', 'raid', 'xcm', 'xco', 'dhi', 'dhu', 'ciclocrosse', 'ciclismo'];
            const targetUrls = [...new Set([...sitemapUrls,...cyclingListingUrls])].filter(u => {
                const lower = u.toLowerCase();
                const hasExplicitYear = years.some(year => lower.includes(year));
                const isCycling = CYCLING_TERMS.some(term => lower.includes(term));
                const hasYear=/\b20\d{2}\b/.test(lower.replace(/[_-]/g,' '));
                // Current-year neutral slugs and yearless cycling pages need their
                // factual header checked, rather than exclusion by URL wording.
                return cyclingListingUrls.has(u) || hasExplicitYear || (!hasYear && isCycling);
            });

            const plan=history.plan(targetUrls,cyclingListingUrls,undefined,options.batchMode);
            if (options.batchMode) await history.reserve(plan);
            urlsToScrape=plan.urls;
            audit.discover([...targetUrls,...plan.urls,...plan.deferred]);
            for(const [url,reason] of plan.cached)audit.resolve(url,reason === 'saved' ? 'verifiedRecently' : reason);
            for(const url of plan.deferred)audit.resolve(url,'deferred');
            cached=plan.cached.length;
            await logInfo('SCRAPER', `Stop and Go: ${cached} verificações recentes reutilizadas, ${plan.deferred.length} páginas adiadas por limite de pedidos.`);
            await logInfo('SCRAPER', `Stop and Go: ${urlsToScrape.length} cabeçalhos de provas a validar...`);
        }

        const todayZero = new Date();
        todayZero.setHours(0, 0, 0, 0);

        for (let i = progress?.nextIndex || 0; i < urlsToScrape.length; i++) {
            // Each durable workflow step stays comfortably inside the server limit.
            // Never restart discovery or already settled pages in the next step.
            if(i-(progress?.nextIndex||0)>=60 || Date.now()-stageStarted>=180000) {
                continuation={urls:urlsToScrape,nextIndex:i,outcomes:audit.checkpoint(),cached,notBefore:sourceFetch.nextAllowedAt?.()||Date.now()+2000};
                return {continuation};
            }
            const url=urlsToScrape[i];
            await settleSourceBatch([url],async (url) => {
                try {
                    let header = null;
                    let eventHtml = null;
                    let retries = 1;
                    for (let attempt = 0; attempt <= retries; attempt++) {
                        try {
                            const evtRes = await sourceFetch(url);
                            if (evtRes.ok) {
                                const evtHtml = await evtRes.text();
                                header = readStopAndGoHeader(evtHtml);
                                eventHtml = evtHtml;
                                break;
                            }
                            assertSourceAccess(evtRes, 'Stop and Go');
                            if ([404,410].includes(evtRes.status)) {audit.resolve(url,'unavailable');return;}
                        } catch(e) { if (e.code === 'SOURCE_ACCESS_DENIED') throw e; }
                        await delay(500);
                    }

                    const exclusion=stopAndGoEarlyExclusion(header,years,todayZero.toISOString().slice(0,10));
                    if(exclusion){audit.resolve(url,exclusion);return;}
                    if (!header || !header.knownModality || (header.cycling && !header.sortDate)) {
                        await audit.fail(url,header?.cycling&&header.publishedDateLabel?`intervalo de datas publicado inválido para uma prova: ${header.publishedDateLabel}`:'cabeçalho/modalidade/data não reconhecidos');
                        return;
                    }
                    if (!header.cycling) {audit.resolve(url,'nonCycling');return;}
                    if (!stopAndGoWithinYears(header, years)) {audit.resolve(url,'outsideYears');return;}

                    const raceDates = detectRaceDate({ date: header.date, sortDate: header.sortDate });
                    const effectiveEnd = raceDates?.raceEndDateISO ? new Date(raceDates.raceEndDateISO + 'T23:59:59.999Z') : new Date(header.sortDate);
                    if (effectiveEnd < todayZero) {audit.resolve(url,'past');return;}

                    const slug = url.split('/').filter(Boolean).pop();
                    const id = 'stopandgo-' + slug;

                    const { opensAt, closesAt, temporalEvidence, venue } = await deepScrapeStopAndGo(url, eventHtml, sourceFetch, header);

                    const eventData = {
                        tag:getTag(header.title, header.modality), ambito:getAmbito(header.title, '', '', 'Stop and Go'),
                        title: toTitleCase(header.title),
                        date: header.date,
                        sortDate: header.sortDate,
                        details: header.location,
                        ...(venue && {venue}),
                        source: 'Stop and Go',
                        link: url,
                        ...(temporalEvidence && {temporalEvidence}),
                        ...(opensAt && { registrationOpensAt: opensAt }),
                        ...(closesAt && { registrationClosesAt: closesAt })
                    };

                    await saveOrMergeEvent(prisma, { id, ...eventData }, { ...options, verifiedSource: 'Stop and Go' });
                    processedCount++;
                    audit.resolve(url,'saved');
                } catch (err) {
                    await audit.fail(url,err.message);
                    if (err.code === 'SOURCE_ACCESS_DENIED') throw err;
                }
            });
        }

        await sourceFetch.markResolved?.();
        await logInfo('SCRAPER', `Sincronização Stop and Go concluída (${audit.counts().saved} provas futuras processadas na BD)`);
        return processedCount;
    } catch (err) {
        await logError('SCRAPER', `Erro no scraping Stop and Go: ${err.message}`, err);
        throw err;
    } finally {
        if(continuation)await options.onCoverage?.({...audit.counts(),cached,...(options.batchMode === 'resume' ? {backlog:true} : {})});
        else await audit.finish();
        if(urlsToScrape?.length) {
            const outcomes=new Map(audit.checkpoint());
            const checked=urlsToScrape.slice(progress?.nextIndex||0,continuation?.nextIndex);
            await history.save(checked.map(url=>[url,outcomes.get(url)])).catch(()=>logError('SCRAPER','Stop and Go: falha ao guardar o histórico de leitura.'));
        }
    }
};
