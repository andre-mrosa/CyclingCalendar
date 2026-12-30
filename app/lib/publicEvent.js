// Explicit output contract for the minimal calendar. This limits republication;
// it does not establish permission to extract a source's database.
import {categoryStatus} from '../utils/categoryEvidence.js';
import {cleanTemporalEvidence} from '../utils/partialDates.js';
import { withRaceDay } from './merging/raceWeekend.js';
import {projectRaceFacts} from '../utils/raceFacts.js';
import {eventDateDisplay} from '../utils/eventDateDisplay.js';
import {isCancelled,lisbonWallClock} from '../utils/planning.js';
import {confirmedStart,matchesFederation} from './federationMatch.js';
import {references,reviewedVenue} from './editionReferences.js';
export const PUBLIC_EVENT_SELECT = Object.freeze(Object.fromEntries([
    'id', 'title', 'date', 'sortDate', 'tag', 'ambito', 'escaloes', 'licenca',
    'regiao', 'distrito', 'source', 'link', 'registrationOpensAt', 'registrationClosesAt',
    'categoryEvidence','lastVerifiedAt','lastVerifiedSource','temporalEvidence','raceFacts',
].map(key => [key, true])));

export const SOURCE_HOSTS = ['fpciclismo.pt', 'cabreirasolutions.com', 'stopandgo.net',
    'apedalar.pt', 'recordepessoal.pt', 'classificacoes.net'];

function isAllowedHost(host) {
    if (!host || host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) return false;
    if (/\.(?:test|local|localhost|internal|example|invalid|onion)$/i.test(host)) return false;
    for (const brand of SOURCE_HOSTS) {
        if (host.includes(brand) && !host.endsWith(brand)) return false;
    }
    return /\.[a-z]{2,}$/i.test(host);
}

export function isFpcUrl(url) {
    if (typeof url !== 'string' || !url) return false;
    try {
        const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
        return host === 'fpciclismo.pt' || host.endsWith('.fpciclismo.pt');
    } catch {
        return url.toLowerCase().includes('fpciclismo.pt');
    }
}

export function originalEventUrl(value) {
    if (typeof value !== 'string' || /[\r\n\\]/.test(value)) return null;
    try {
        const url = new URL(value);
        const host = url.hostname.replace(/^www\./, '').toLowerCase();
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port ||
            !isAllowedHost(host) || /\.(?:pdf|gpx|kml|png|jpe?g|webp|svg|gif|zip)$/i.test(url.pathname) ||
            /^\/(?:media|download|ficheiro|admin|api)(?:\/|$)/i.test(url.pathname)) return null;
        // Do not pass tracking parameters or fragments to the source.
        for (const key of [...url.searchParams.keys()]) if (/^(?:utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
        url.hash = '';
        return url.href;
    } catch { return null; }
}

// An import reference is not necessarily a destination for a cyclist.
// Match event routes, never a federation calendar, a login or a platform index.
function isPlatformPage(href) {
    const url = new URL(href);
    const host = url.hostname.replace(/^www\./, '');
    const path = url.pathname.replace(/\/$/, '').toLowerCase();
    const param = name => /^[\w-]+$/.test(url.searchParams.get(name) || '');
    if (!path) {
        return ['inscricoes.cabreirasolutions.com', 'registerandgo.net'].includes(host) && param('evento');
    }
    if (/\/(?:home|login|sign-in|calendar|calendario|index\.php|eventos|events|rules|conditions|contactos|inscricoes)$/.test(path)
        && host !== 'sportchip.net') return false;
    switch (host) {
        case 'stopandgo.net': return /^\/events\/[\w-]+$/.test(path);
        case 'cabreirasolutions.com': return /^\/(?:evento?|ngps)\/[\w-]+$/.test(path);
        case 'apedalar.pt':
        case 'apedalar.com': return /^\/eventos\/(?:info\/\d+|\d+\/info|(?!info$)[\w-]+)$/.test(path);
        case 'recordepessoal.pt': return /^\/(?:evento|inscricao)\/[\w-]+$/.test(path);
        case 'classificacoes.net': return /^\/modalidades\/[\w-]+\/[\w-]+(?:\/\d+)?$/.test(path);
        case 'bttmanager.com': return /^\/eventos\/[\w-]+(?:\/\d+(?:\/intro)?)?$/.test(path);
        case 'sportchip.net': return path === '/index.php' && param('pg') && param('id');
        case 'queroir.pt':
        case 'sinctime.com': return /^\/evento\/[\w-]+$/.test(path);
        case 'bestmove.pt': return /^\/eventos\/[\w-]+$/.test(path);
        case 'racingtime.pt': return /^\/[\w-]+$/.test(path) && param('p');
        case 'lap2go.com': return /^\/(?:(?:pt|en)\/(?:event\/)?)?[\w-]+-[\w-]+$/.test(path);
        case 'start2win.pt': return /^\/[\w-]+-\d{4}$/.test(path);
        case 'bikeservice.pt': return /^\/inicial-[\w-]+$/.test(path);
        default: return false;
    }
}

export function platformEventUrl(value) {
    const href = originalEventUrl(value);
    return href && isPlatformPage(href) ? href : null;
}

export function evidenceUrl(value) {
    const href = originalEventUrl(value);
    return href && !isFpcUrl(href) ? href : null;
}

export function getPreferredEventLink(primaryLink, extraLinks) {
    const parse = (links) => {
        if (!links) return [];
        if (typeof links === 'string') {
            const trimmed = links.trim();
            if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
                try { return parse(JSON.parse(trimmed)); } catch {}
            }
            return [trimmed];
        }
        if (Array.isArray(links)) {
            return links.flatMap(parse);
        }
        if (typeof links === 'object' && links !== null) {
            return [links];
        }
        return [];
    };

    const candidates = [];
    if (primaryLink) candidates.push(primaryLink);
    for (const item of parse(extraLinks)) {
        if (typeof item === 'string') candidates.push(item);
        else if (item && item.link) candidates.push(item.link);
    }

    const validUrls = [];
    const seen = new Set();
    for (const cand of candidates) {
        const validated = originalEventUrl(cand);
        if (validated && !seen.has(validated.toLowerCase())) {
            seen.add(validated.toLowerCase());
            validUrls.push(validated);
        }
    }

    if (!validUrls.length) return null;

    // Prefer non-FPC links because FPC events have almost no info compared to other sources
    const nonFpc = validUrls.filter(url => !isFpcUrl(url));
    if (nonFpc.length > 1) {
        const platform = nonFpc.find(isPlatformPage);
        if (platform) return platform;
    }
    if (nonFpc.length > 0) {
        const bestNonFpc = nonFpc.find(url => !/(?:registrations\/create|\/rules$|\/conditions$|\/download\/|\/print\/)/i.test(url));
        return bestNonFpc || nonFpc[0];
    }

    const specificFpc = validUrls.find(url => !/\/calendario\/?$/i.test(new URL(url).pathname));
    return specificFpc || validUrls[0];
}

function label(value, max = 180) {
    if (typeof value !== 'string' || /[<>\r\n]/.test(value) || value.length > max) return '';
    return value.trim();
}

export function toPublicEvent(event) {
    if (!event || event.source?.includes('Quarentena')) return null;
    // Older FPC imports sometimes put an email or an incomplete hostname in
    // the link column. Use the same safe source as the current FPC importer.
    const fromFederation = event.source === 'FPC' && typeof event.id === 'string' && event.id.startsWith('fpc-') &&
        typeof event.title === 'string' && typeof event.date === 'string' &&
        event.id === 'fpc-' + event.title.replace(/\s+/g, '-').toLowerCase() + '-' + event.date.replace(/\s+/g, '-');
    const link = getPreferredEventLink(event.link, event.extraLinks) || originalEventUrl(event.link) ||
        (fromFederation ? 'https://www.fpciclismo.pt/calendario' : null);
    const title = label(event.title, 300);
    if (!link || !title) return null;
    let escaloes = event.escaloes;
    if (typeof escaloes === 'string') { try { escaloes = JSON.parse(escaloes); } catch { escaloes = []; } }
    const result = {
        id: String(event.id), title, date: label(event.date, 100),
        sortDate: event.sortDate instanceof Date ? event.sortDate.toISOString() : label(event.sortDate, 40),
        tag: label(event.tag, 80),
        ambito: label(event.ambito, 80),
        escaloes: Array.isArray(escaloes) ? escaloes.map(value => label(value, 60)).filter(Boolean).slice(0, 20) : [],
        licenca: label(event.licenca, 60),
        regiao: label(event.regiao, 100), distrito: label(event.distrito, 100),
        source: label(event.source, 180), link,
        categoryEvidence: categoryStatus(event).status==='published' ? {version:1,...categoryStatus(event)} : null,
        lastVerifiedAt: event.lastVerifiedAt && Number.isFinite(new Date(event.lastVerifiedAt).getTime()) ? new Date(event.lastVerifiedAt).toISOString() : null,
        lastVerifiedSource: label(event.lastVerifiedSource,100),
        ...(cleanTemporalEvidence(event.temporalEvidence)?{temporalEvidence:cleanTemporalEvidence(event.temporalEvidence)}:{}),
    };
    if (event.registrationOpensAt) {
        result.registrationOpensAt = event.registrationOpensAt instanceof Date ? event.registrationOpensAt.toISOString() : event.registrationOpensAt;
    }
    if (event.registrationClosesAt) {
        result.registrationClosesAt = event.registrationClosesAt instanceof Date ? event.registrationClosesAt.toISOString() : event.registrationClosesAt;
    }
    const row=withRaceDay(result);
    const venue=event.raceFacts?.origin==='organizer'?null:reviewedVenue(row);
    if(venue)row.distrito=venue;
    if(event.raceFacts&&!isCancelled(row)){
        const key=event.raceFacts.federationKey;
        if(key&&!matchesFederation(row,key,event.raceFacts.day,event.raceFacts.endDay))return row;
        if(event.raceFacts.origin==='primary' && event.raceFacts.version===1 &&
            event.raceFacts.referenceOnly===true && references[key]?.check && event.raceFacts.sourceUrl===references[key].url){
            const age=Date.now()-Date.parse(event.raceFacts.checkedAt);
            if(age>=0 && age<9*86400000)row.reviewedReference={key,checkedAt:new Date(event.raceFacts.checkedAt).toISOString()};
        }
        const facts=projectRaceFacts(event.raceFacts,eventDateDisplay(row).start,originalEventUrl(event.raceFacts.sourceUrl),
            originalEventUrl(event.raceFacts.secondUrl));
        if(facts)row.raceFacts=facts;
        if(event.raceFacts.startKey){
            const start=confirmedStart(row,event.raceFacts,lisbonWallClock().slice(0,10));
            if(start){
                row.distrito=start.location;
                row.startSource=start.url;
            }
        }
    }
    return row;
}

export { retiredContentResponse } from './retiredContent.js';
