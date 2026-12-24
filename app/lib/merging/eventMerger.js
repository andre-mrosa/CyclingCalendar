import { isSameEvent } from './eventMatcher.js';
import { locationKey, publicVenue } from '../publishedVenue.js';
import { isIngestionAlias, officialRaceDay } from './editionIdentity.js';
import { withRaceDay } from './raceWeekend.js';
import { getEventDiscipline, getEventCategories, publishedEventCategories, RACE_TAXONOMY, isOfficialNationalChampionship } from '../../utils/eventClassifier.js';
import { getAmbito } from '../scrapers/utils.js';
import { originalEventUrl, getPreferredEventLink, isFpcUrl } from '../publicEvent.js';
import { SOURCE_REVIEWS } from '../contentReleasePolicy.js';
import { Prisma } from '@prisma/client';
import {cleanTemporalEvidence,raceMonth,organizerSeries} from '../../utils/partialDates.js';
import { publishedCategoryEvidence, mergeCategoryEvidence } from '../../utils/categoryEvidence.js';

/**
 * Combina duas listas de links extras sem duplicar URLs
 */
export function mergeExtraLinks(linksJson1, linksJson2) {
    const parse = (json) => {
        if (!json) return [];
        if (Array.isArray(json)) return json;
        try {
            const parsed = JSON.parse(json);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    };

    const list1 = parse(linksJson1);
    const list2 = parse(linksJson2);

    const merged = [];
    const seenUrls = new Set();

    for (const item of [...list1, ...list2]) {
        if (item && item.link && !seenUrls.has(item.link.toLowerCase())) {
            seenUrls.add(item.link.toLowerCase());
            merged.push(item);
        }
    }

    return merged.length > 0 ? JSON.stringify(merged) : null;
}

/**
 * Combina duas listas de escalões em formato JSON
 */
export function mergeEscaloes(escJson1, escJson2) {
    const parse = (json) => {
        if (!json) return [];
        if (Array.isArray(json)) return json;
        try {
            const parsed = JSON.parse(json);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    };

    const list1 = parse(escJson1);
    const list2 = parse(escJson2);

    const combined = Array.from(new Set([...list1, ...list2])).filter(Boolean);
    return combined.length > 0 ? JSON.stringify(combined) : JSON.stringify(['Todos (Aberto)']);
}

/**
 * Combina os valores de duas fontes (ex: "FPC" e "Cabreira" -> "FPC, Cabreira")
 */
export function mergeSources(source1, source2) {
    const set = new Set();
    if (source1) source1.split(',').map(s => s.trim()).filter(Boolean).forEach(s => set.add(s));
    if (source2) source2.split(',').map(s => s.trim()).filter(Boolean).forEach(s => set.add(s));
    return Array.from(set).join(', ') || 'FPC';
}

/**
 * Combina dois registos da mesma prova campo a campo
 */
export function mergeEventRecords(existing, incoming) {
    const sources = mergeSources(existing.source, incoming.source);
    const escaloes = mergeEscaloes(existing.escaloes, incoming.escaloes);

    // Links cruzados: Preservação inteligente de todas as plataformas
    const parseLinks = (linksJson) => {
        if (!linksJson) return [];
        if (Array.isArray(linksJson)) return linksJson;
        try {
            const parsed = JSON.parse(linksJson);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    };

    let extraLinksList = [...parseLinks(existing.extraLinks), ...parseLinks(incoming.extraLinks)];

    // Escolhe o link preferido: se a prova existir noutro link para além da FPC, vai para esse link
    const preferredLink = getPreferredEventLink(
        existing.link,
        [incoming.link, existing.extraLinks, incoming.extraLinks]
    ) || existing.link || incoming.link;

    for (const linkItem of [{ link: existing.link, source: existing.source }, { link: incoming.link, source: incoming.source }]) {
        if (linkItem.link && linkItem.link.toLowerCase() !== preferredLink?.toLowerCase()) {
            const isFpc = isFpcUrl(linkItem.link);
            const label = isFpc
                ? 'Ficha Homologação FPC'
                : linkItem.source?.includes('Cabreira')
                    ? 'Site Oficial Cabreira'
                    : linkItem.source?.includes('Stop')
                        ? 'Inscrições Stop & Go'
                        : linkItem.source?.includes('Recorde Pessoal')
                            ? 'Inscrições Recorde Pessoal'
                            : linkItem.source?.includes('Apedalar')
                                ? 'Inscrições Apedalar'
                                : linkItem.source?.includes('Classificações')
                                    ? 'Classificações e Resultados'
                                    : 'Página da Organização';

            if (!extraLinksList.some(l => l.link?.toLowerCase() === linkItem.link.toLowerCase())) {
                extraLinksList.push({ label, link: linkItem.link });
            }
        }
    }

    // Deduplicar lista final de links extras e omitir o link primário
    const seenUrls = new Set();
    if (preferredLink) seenUrls.add(preferredLink.toLowerCase());
    const finalExtraLinks = [];
    for (const item of extraLinksList) {
        if (item && item.link && !seenUrls.has(item.link.toLowerCase())) {
            seenUrls.add(item.link.toLowerCase());
            finalExtraLinks.push(item);
        }
    }
    const extraLinks = finalExtraLinks.length > 0 ? JSON.stringify(finalExtraLinks) : null;
    let primaryLink = preferredLink;

    // Priorizar data real caso uma delas seja placeholder ou se incoming tiver intervalo " a "
    const isExistingPlaceholder = !existing.date || existing.date.includes('DEFINIR') || existing.date.includes('A definir');
    const isIncomingPlaceholder = !incoming.date || incoming.date.includes('DEFINIR') || incoming.date.includes('A definir');

    let date = existing.date;
    let sortDate = existing.sortDate;

    if (isExistingPlaceholder && !isIncomingPlaceholder) {
        date = incoming.date;
        sortDate = incoming.sortDate;
    } else if (!isExistingPlaceholder && !isIncomingPlaceholder) {
        if (incoming.date && incoming.date.includes(' a ') && !existing.date?.includes(' a ')) {
            date = incoming.date;
            sortDate = incoming.sortDate;
        }
    } else if (isExistingPlaceholder && isIncomingPlaceholder) {
        date = incoming.date || existing.date;
        sortDate = incoming.sortDate || existing.sortDate;
    }

    // Localização mais completa
    let details = existing.details;
    if (!details || details === 'A definir' || (incoming.details && incoming.details.length > details.length)) {
        details = incoming.details;
    }

    // Fresh official rows/header data repair previously guessed dates/locations.
    if (incoming.source === 'FPC' || (incoming.source === 'Stop and Go' && existing.source === 'Stop and Go')) {
        date = incoming.date;
        sortDate = incoming.sortDate;
        if (incoming.details && details) {
            const incomingParts = incoming.details.split('|');
            const existingParts = String(details).split('|');
            const incomingLocRaw = incomingParts[0].trim();
            const existingLocRaw = existingParts[0].trim();
            
            const normIncomingLoc = incomingLocRaw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
            const normExistingLoc = existingLocRaw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
            
            if (normExistingLoc === 'portugal' || normExistingLoc === 'portugal continental') {
                details = incoming.details;
            } else if (!normExistingLoc.includes(normIncomingLoc) && normIncomingLoc !== 'portugal') {
                // Se as localidades não coincidem, não descartamos nenhuma. Combinamos!
                // Assim mantemos "Azabuxo" quando a FPC envia apenas "Leiria".
                const incomingTag = incomingParts.length > 1 ? ` | ${incomingParts.slice(1).join('|').trim()}` : '';
                const existingTag = existingParts.length > 1 ? ` | ${existingParts.slice(1).join('|').trim()}` : '';
                const finalTag = incomingTag || existingTag;
                
                // Coloca a localidade específica primeiro, seguida do município
                details = existingLocRaw.length > incomingLocRaw.length 
                    ? `${existingLocRaw}, ${incomingLocRaw}${finalTag}`
                    : `${incomingLocRaw}, ${existingLocRaw}${finalTag}`;
            } else {
                // Se um inclui o outro (ex: "Azabuxo, Leiria" inclui "Leiria"), guarda a string mais completa.
                details = existingLocRaw.length >= incomingLocRaw.length ? details : incoming.details;
            }
        } else {
            details = incoming.details || details;
        }
    }

    // Programa e Documentos: se ambos tiverem conteúdo útil, combina sem perda
    let programa = existing.programa || incoming.programa;
    if (existing.programa && incoming.programa && existing.programa !== incoming.programa) {
        if (existing.source?.includes('FPC') && (incoming.source?.includes('Cabreira') || incoming.source?.includes('Stop'))) {
            programa = `${incoming.programa}<br/><br/>${existing.programa}`;
        }
    }

    const official = incoming.source === 'FPC' ? incoming : existing.source?.includes('FPC') ? existing : null;
    const finalTitle = official && isOfficialNationalChampionship(official) ? official.title : existing.title || incoming.title;
    const finalTag = getEventDiscipline({
        title: finalTitle,
        details: official?.details || details,
        tag: official?.tag || incoming.tag || existing.tag,
        description: existing.description || incoming.description || ''
    });
    const finalAmbito = getAmbito(finalTitle, official?.details || details || '', finalTag, sources);

    const verified = [existing, incoming].filter(event => event.lastVerifiedAt && Number.isFinite(new Date(event.lastVerifiedAt).getTime())).sort((a, b) => new Date(b.lastVerifiedAt) - new Date(a.lastVerifiedAt))[0];
    return {
        ...(verified ? { lastVerifiedAt: verified.lastVerifiedAt, lastVerifiedSource: verified.lastVerifiedSource } : {}),
        title: finalTitle,
        date: date,
        sortDate: sortDate,
        details: details,
        tag: finalTag,
        ambito: finalAmbito,
        escaloes: escaloes,
        licenca: existing.licenca && existing.licenca !== 'Todas' ? existing.licenca : (incoming.licenca || existing.licenca),
        regiao: existing.regiao && existing.regiao !== 'Todas' ? existing.regiao : (incoming.regiao || existing.regiao),
        distrito: existing.distrito && existing.distrito !== 'Todos' ? existing.distrito : (incoming.distrito || existing.distrito),
        source: sources,
        link: primaryLink,
        extraLinks: extraLinks,
        organizador: existing.organizador || incoming.organizador,
        registrationOpensAt: existing.registrationOpensAt || incoming.registrationOpensAt,
        registrationClosesAt: existing.registrationClosesAt || incoming.registrationClosesAt,
        prices: existing.prices || incoming.prices,
        description: existing.description || incoming.description,
        insurance: existing.insurance || incoming.insurance,
        prizes: existing.prizes || incoming.prizes,
        programa: programa,
        logo: existing.logo || incoming.logo,
        image: existing.image || incoming.image,
        gpxData: incoming.gpxData || existing.gpxData,
        lat: incoming.lat || existing.lat,
        lng: incoming.lng || existing.lng
    };
}

/**
 * Salva um novo evento ou faz merge inteligente se a prova já existir na base de dados
 */
let municipalitiesCache = null;

const MINIMAL_SOURCE_NAMES = new Set(Object.keys(SOURCE_REVIEWS));

function getOriginalSourceLink(event) {
    return getPreferredEventLink(event?.link, event?.extraLinks);
}

export function toMinimalScrapedEvent(event) {
    const source = String(event?.source || '').trim();
    if (!MINIMAL_SOURCE_NAMES.has(source)) return null;
    const title = String(event?.title || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const date = String(event?.date || '').replace(/\s+/g, ' ').trim().slice(0, 100);
    const sortDate = new Date(event?.sortDate || '');
    if (!event?.id || !title || !date || !Number.isFinite(sortDate.getTime())) return null;

    const location = [event?.details, event?.distrito, event?.regiao]
        .map(value => String(value || '').split('|')[0].replace(/\s+/g, ' ').trim())
        .find(value => value && value.length <= 120) || '';
    const link = getOriginalSourceLink(event);
    if (!link) return null;
    // Keep the original locality for edition matching. Only the displayed
    // location may be refined from this edition's own structured address.
    const venue = event.venue && publicVenue({source,link,title,distrito:event.venue}) ? event.venue : null;
    return {
        id: String(event.id), title, date, sortDate, details: location || null,
        regiao: location || null, distrito: venue || location || null,
        source, link,
        ...(cleanTemporalEvidence(event.temporalEvidence)?{temporalEvidence:cleanTemporalEvidence(event.temporalEvidence)}:{}),
        ...classifyScrapedEvent({ ...event, title, source }),
        ...(publishedCategoryEvidence({...event,title,link}) ? {categoryEvidence:publishedCategoryEvidence({...event,title,link})} : {}),
    };
}

// Every active scraper passes this boundary, for creates, updates and matches.
// Use published titles/structured fields, never promotional descriptions.
export function classifyScrapedEvent(event) {
    const facts = minimalClassification(event);
    // The part before "|" is a location. "Pista", "Estrada" and "BMX"
    // can all occur in a venue name without identifying the competition.
    const evidence = { ...event, description: '', details:(event.details || '').split('|').slice(1).join('|') };
    const titleTag = getEventDiscipline({ ...evidence, tag: '' });
    // A generic ride name must not erase the published modality (e.g. Rota + BTT).
    const tag = titleTag && titleTag !== 'Passeio / Lazer' ? titleTag : getEventDiscipline(evidence);
    if (tag) facts.tag = tag;
    const scope = getAmbito(event.title, event.source === 'FPC' ? evidence.details : '', tag, event.source);
    if (scope) facts.ambito = scope;
    // Neither a generic cup nor an unknown event implies national/open status.
    else if (event.source !== 'FPC' && (facts.ambito === 'Taça de Portugal' || facts.ambito === 'Prova Aberta')) delete facts.ambito;
    const categories = getEventCategories({ ...event, escaloes: [
        ...JSON.parse(facts.escaloes || '[]'), ...publishedEventCategories(event.title || ''), ...(event.publishedCategories || []),
    ] });
    if (categories.length) facts.escaloes = JSON.stringify([...new Set(categories)]);
    return facts;
}

function minimalClassification(event) {
    const facts = {};
    if (RACE_TAXONOMY.some(group => group.discipline === event.tag || group.specialities.includes(event.tag))) facts.tag = event.tag;
    // The FPC parser also reads CN from its class column before discarding that column.
    if (['Prova Aberta','Regional','Nacional','Taça de Portugal','Internacional'].includes(event.ambito) ||
        (event.ambito === 'Campeonato Nacional' && (event.source === 'FPC' || isOfficialNationalChampionship(event)))) facts.ambito = event.ambito;
    if (['Competição','CPT / Lazer','Lazer'].includes(event.licenca)) facts.licenca = event.licenca;
    let categories = event.escaloes;
    if (typeof categories === 'string') { try { categories = JSON.parse(categories); } catch { categories = []; } }
    const allowed = new Set(['Elite','Elite Amador','Sub-23','Sub-19 (Juniores)','Sub-17 (Cadetes)','Sub-15 (Juvenis)',
        'Masters / Veteranos','Femininas','Escolas','Profissional (UCI)','Todos (Aberto)','Geral / Vários','Geral / Aberto']);
    const accepted = Array.isArray(categories) ? [...new Set(categories.filter(value => allowed.has(value)))] : [];
    if (accepted.length) facts.escaloes = JSON.stringify(accepted);
    for (const field of ['registrationOpensAt','registrationClosesAt']) {
        const date = event[field] ? new Date(event[field]) : null;
        if (date && Number.isFinite(date.getTime())) facts[field] = date;
    }
    return facts;
}
function mergeMinimalClassification(existing, incoming, options) {
    const incomingOfficial = incoming.source === 'FPC';
    const existingOfficial = (existing.source || '').split(',').some(source => source.trim() === 'FPC');
    const facts = Object.fromEntries(Object.entries(minimalClassification(incoming)).filter(([key]) =>
        key.startsWith('registration') || incomingOfficial || !existingOfficial || !existing[key]));
    const evidence=mergeCategoryEvidence(existing.categoryEvidence,incoming.categoryEvidence,incoming.source);
    if(evidence)facts.categoryEvidence=evidence;
    else if(existing.categoryEvidence)facts.categoryEvidence=Prisma.DbNull;
    if(incoming.temporalEvidence) {
        const temporal={...existing.temporalEvidence,...incoming.temporalEvidence};
        for(const [key,field] of [['registrationOpen','registrationOpensAt'],['registrationClose','registrationClosesAt']]) {
            if(existing[field]&&incoming[field]&&existing.temporalEvidence?.[key]?.precision!=='month'&&incoming.temporalEvidence[key]?.precision==='month') {
                delete facts[field];
                if(existing.temporalEvidence?.[key])temporal[key]=existing.temporalEvidence[key];else delete temporal[key];
            }
        }
        if(!raceMonth(existing)&&raceMonth(incoming)) {
            if(existing.temporalEvidence?.race)temporal.race=existing.temporalEvidence.race;else delete temporal.race;
        }
        facts.temporalEvidence=temporal;
    }else if(existing.temporalEvidence) {
        const temporal={...existing.temporalEvidence};
        for(const [key,field] of [['registrationOpen','registrationOpensAt'],['registrationClose','registrationClosesAt']])if(incoming[field])delete temporal[key];
        if(!raceMonth(incoming))delete temporal.race;
        facts.temporalEvidence=temporal;
    }
    // Recollection must also remove obsolete guesses when current evidence is unknown.
    if (incomingOfficial || !existingOfficial) {
        for (const field of ['tag', 'ambito']) if (!incoming[field]) facts[field] = null;
        if (!incoming.tag && (options.preserveDiscipline || (incomingOfficial && existing.source !== 'FPC'))) delete facts.tag;
        const sameSource=(existing.source||'').split(',').some(source=>source.trim()===incoming.source);
        if((incomingOfficial||sameSource)&&!incoming.escaloes)facts.escaloes='[]';
    }
    if (facts.escaloes && existing.escaloes) {
        let before = []; try { before = JSON.parse(existing.escaloes); } catch {}
        if (!Array.isArray(before)) before = [];
        const after = JSON.parse(facts.escaloes);
        const sameSource = (existing.source || '').split(',').some(source => source.trim() === incoming.source);
        const retained = incomingOfficial || sameSource ? [] : before.filter(value => !['Geral / Vários','Geral / Aberto','Todos (Aberto)'].includes(value));
        facts.escaloes = JSON.stringify([...new Set([...retained,...after])]);
    }
    return facts;
}

export const normalizeLocation = value => String(value || '').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

async function assignEventCoordinates(prisma, event) {
    if (!municipalitiesCache) {
        const rows = await prisma.municipality.findMany();
        municipalitiesCache = {};
        for (const row of rows) {
            municipalitiesCache[row.name] = { lat: row.lat, lng: row.lng };
        }
    }

    let loc = event.regiao || '';
    if (!loc && event.details) {
        const lines = event.details.split('\n');
        for (const line of lines) {
            if (line.toLowerCase().includes('local:')) {
                loc = line.replace(/.*local:/i, '').trim();
            }
        }
    }
    const normLoc = normalizeLocation(loc || '');
    const title = normalizeLocation(event?.title || '');
    const details = normalizeLocation(event?.details || '');

    // Check if any part of locality matches a municipality
    if (normLoc) {
        const parts = normLoc.split(' ');
        for (let i = 0; i < parts.length; i++) {
            for (let j = i + 1; j <= parts.length; j++) {
                const subLoc = parts.slice(i, j).join(' ');
                if (municipalitiesCache[subLoc]) {
                    event.lat = municipalitiesCache[subLoc].lat;
                    event.lng = municipalitiesCache[subLoc].lng;
                    return;
                }
            }
        }
    }
    
    const scope = normalizeLocation(event?.ambito || '');
    for (const key of Object.keys(municipalitiesCache)) {
        if (scope.includes(key) || title.includes(key)) {
            event.lat = municipalitiesCache[key].lat;
            event.lng = municipalitiesCache[key].lng;
            return;
        }
    }

    if (details) {
        for (const key of Object.keys(municipalitiesCache)) {
            if (details.includes(key)) {
                event.lat = municipalitiesCache[key].lat;
                event.lng = municipalitiesCache[key].lng;
                return;
            }
        }
    }

    // 2. Geocoding Fallback (if no municipality matched)
    let geocodeQuery = '';
    if (event.regiao) {
        geocodeQuery = event.regiao.split('|')[0].trim();
    } else if (event.details) {
        // e.g. "Gafanha de Áquem | CPT - Prova Aberta"
        geocodeQuery = event.details.split('|')[0].replace(/local:/i, '').trim();
    } else {
        geocodeQuery = event.title.replace(/\b(de|da|do|ciclismo|btt|passeio|prova|aberta|rota|trilhos|grande|prémio|premio|troféu|trofeu)\b/gi, '').trim();
    }
    
    // Remove year numbers
    geocodeQuery = geocodeQuery.replace(/\b20\d{2}\b/g, '').trim();

    if (!geocodeQuery || geocodeQuery.length < 3) return;
    const queryStr = geocodeQuery.toLowerCase();

    try {
        const cacheHit = await prisma.locationCache.findUnique({ where: { query: queryStr } });
        if (cacheHit) {
            if (cacheHit.lat !== 0) {
                event.lat = cacheHit.lat;
                event.lng = cacheHit.lng;
            }
            return;
        }

        const fetchUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(geocodeQuery + ', Portugal')}&format=json&limit=1`;
        const res = await fetch(fetchUrl, {
            headers: { 'User-Agent': 'CyclingCalendar.pt (+https://cyclingcalendar.pt)' }
        });
        
        if (res.ok) {
            const data = await res.json();
            // Respect Nominatim usage policy (1 request per second max)
            await new Promise(r => setTimeout(r, 1500));

            let lat = 0;
            let lng = 0;
            if (data && data.length > 0) {
                lat = parseFloat(data[0].lat);
                lng = parseFloat(data[0].lon); // nominatim uses lon
                event.lat = lat;
                event.lng = lng;
            }
            
            await prisma.locationCache.create({
                data: { query: queryStr, lat, lng }
            });
        }
    } catch (e) {
        // Silently fail on network/DB errors and don't block the scraper
    }
}

function sourcePageIdentity(event) {
    const hosts = {Cabreira:'cabreirasolutions.com','Stop and Go':'stopandgo.net',Apedalar:'apedalar.pt','Recorde Pessoal':'recordepessoal.pt'};
    const host = hosts[event.source];
    if (!host) return null;
    try {
        const url = new URL(event.link);
        if (url.hostname.replace(/^www\./,'') !== host || !/^\/(?:eventos?|events)\/[^/]+\/?$/.test(url.pathname.replace('/eventos/info/','/eventos/'))) return null;
        return host + url.pathname.replace('/eventos/info/','/eventos/').replace(/\/$/,'');
    } catch { return null; }
}

// Federation rows often contain a region and an administrative title. Keep
// the event page's name/location on subsequent federation passes, independent
// of the order in which the sources were read.
function mergedListing(existing,incoming) {
    const raceDay = officialRaceDay(existing,incoming) || incoming;
    const registration = incoming.source === 'FPC' && existing.source !== 'FPC' &&
        existing.link && !isFpcUrl(existing.link);
    const primary = registration ? existing : incoming;
    const fallback = registration ? incoming : existing;
    // A later generic registration header must not erase a Cabreira start.
    // A new organizer pass, changed edition or conflicting town invalidates it.
    const priorVenue = incoming.source === 'Stop and Go' && existing.source?.split(/,\s*/).includes('Cabreira') &&
        existing.distrito?.split(',').length === 2 && publicVenue(existing);
    const retain = priorVenue && Number(new Date(existing.sortDate)) === Number(new Date(incoming.sortDate)) &&
        locationKey(priorVenue.address.addressLocality) === locationKey(incoming.distrito?.replace(/,\s*Portugal$/i,''));
    return {
        title:primary.title || fallback.title, date:raceDay.date, sortDate:raceDay.sortDate,
        details:primary.details || fallback.details, regiao:primary.regiao || fallback.regiao,
        distrito:retain ? existing.distrito : primary.distrito || fallback.distrito,
    };
}

export async function saveOrMergeEvent(prisma, eventData, options = {}) {
    eventData = toMinimalScrapedEvent(eventData);
    if (!eventData) throw new Error('Prova rejeitada pela validação mínima; recolha incompleta');
    eventData = withRaceDay(eventData);
    const verification = options.verifiedSource ? { lastVerifiedAt: new Date(), lastVerifiedSource: options.verifiedSource } : {};
    // Report only settled database outcomes; telemetry must never turn a saved
    // event into a failed save or trigger a retry of that write.
    const report = async (result) => {
        try { await options.onResult?.(result); } catch { /* best-effort telemetry */ }
        return result;
    };

    // 1. Procurar por ID exato
    let existingById = await prisma.event.findUnique({
        where: { id: eventData.id }
    });
    const series=organizerSeries(eventData);
    if(!existingById&&series) {
        const year=eventData.sortDate.getUTCFullYear();
        const rows=await prisma.event.findMany({where:{sortDate:{gte:new Date(Date.UTC(year,0,1)),lt:new Date(Date.UTC(year+1,0,1))},NOT:{source:{contains:'Quarentena'}}}});
        const matches=rows.filter(row=>organizerSeries(row)===series);
        if(matches.length>1)throw Error(`Conflito: várias edições ${year} da série ${series}; revisão necessária`);
        if(matches.length===1)existingById=matches[0];
    }
    if(existingById&&series&&!raceMonth(existingById)&&!raceMonth(eventData)&&
       new Date(existingById.sortDate).getTime()!==eventData.sortDate.getTime()&&!String(existingById.source).split(',').map(x=>x.trim()).includes(eventData.source)) {
        throw Error(`Conflito de datas entre fontes para ${eventData.title}; dados anteriores preservados`);
    }
    if(existingById&&raceMonth(eventData)&&!raceMonth(existingById)) {
        const temporal={...eventData.temporalEvidence};
        if(existingById.temporalEvidence?.race)temporal.race=existingById.temporalEvidence.race;else delete temporal.race;
        eventData={...eventData,date:existingById.date,sortDate:new Date(existingById.sortDate),temporalEvidence:temporal};
    }
    // Some providers reuse a yearless slug (and thus the scraper ID) for the
    // next edition. Never replace the previous edition or its favorites.
    if(existingById&&!existingById.source?.includes('Quarentena')&&
        new Date(existingById.sortDate).getUTCFullYear()!==eventData.sortDate.getUTCFullYear()) {
        eventData={...eventData,id:`${eventData.id}-${eventData.sortDate.getUTCFullYear()}`};
        existingById=await prisma.event.findUnique({where:{id:eventData.id}});
    }

    // Several source IDs include the date/title. A postponement must update the
    // same source page even outside the fuzzy ±4-day window, retaining favorites.
    // FPC's shared calendar URL is deliberately ineligible for this identity.
    const pageIdentity = sourcePageIdentity(eventData);
    if (!existingById && pageIdentity) {
        const linked = await prisma.event.findMany({where:{OR:[{link:eventData.link},{extraLinks:{contains:JSON.stringify(eventData.link)}}]}});
        const year = eventData.sortDate.getUTCFullYear();
        const matches = linked.filter(row => !row.source?.includes('Quarentena') &&
            (row.source||'').split(',').some(source=>source.trim()===eventData.source) &&
            new Date(row.sortDate).getUTCFullYear()===year &&
            [row.link, ...(() => {try{return JSON.parse(row.extraLinks||'[]').map(item=>item.link);}catch{return [];}})()]
                .some(link=>sourcePageIdentity({...eventData,link})===pageIdentity));
        if (matches.length > 1) throw Error('Várias provas da mesma época têm a mesma página de origem. Revisão necessária.');
        if (matches.length===1) existingById=matches[0];
    }

    if (existingById) {
        if (existingById.source?.includes('Quarentena')) return report({ action: 'quarantined', event: existingById });
        const preferredLink = getPreferredEventLink(
            eventData.link,
            [existingById.link, existingById.extraLinks, eventData.extraLinks]
        ) || eventData.link || existingById.link;

        const mergedExtraLinks = mergeExtraLinks(
            existingById.extraLinks,
            JSON.stringify([
                ...(existingById.link && existingById.link !== preferredLink ? [{ label: isFpcUrl(existingById.link) ? 'Ficha Homologação FPC' : 'Página da Prova', link: existingById.link }] : []),
                ...(eventData.link && eventData.link !== preferredLink ? [{ label: isFpcUrl(eventData.link) ? 'Ficha Homologação FPC' : 'Página da Prova', link: eventData.link }] : [])
            ])
        );

        const mergedData = {
            ...mergeMinimalClassification(existingById, eventData, options),
            ...mergedListing(existingById,eventData),
            source: mergeSources(existingById.source, eventData.source),
            link: preferredLink,
            ...(mergedExtraLinks ? { extraLinks: mergedExtraLinks } : {})
        };
        const dateRevised = Number(new Date(existingById.sortDate)) !== Number(new Date(mergedData.sortDate));
        const updated = await prisma.event.update({
            where: { id: existingById.id },
            data: { ...mergedData, ...verification }
        });
        return report({ action: 'updated', event: updated, dateRevised });
    }

    // 2. Prefer a confirmed edition over a similar title on a nearby date.
    if (eventData.sortDate) {
        const eventDate = new Date(eventData.sortDate);
        const radius = options.fpcSeason && eventData.source === 'FPC' ? 31 : 1;
        const minDate = new Date(eventDate.getTime() - radius * 86400000);
        const maxDate = new Date(eventDate.getTime() + radius * 86400000);

        const candidates = await prisma.event.findMany({
            where: {
                sortDate: {
                    gte: minDate,
                    lte: maxDate
                }
            }
        });

        const aliases = candidates.filter(row => isIngestionAlias(row, eventData, options.fpcSeason));
        const matches = aliases.length ? aliases : candidates.filter(row => isSameEvent(row, eventData));
        if (matches.length > 1) throw Error('Vários registos correspondem à mesma edição. Revisão necessária.');
        const candidate = matches[0];
        if (candidate) {
            const preferredLink = getPreferredEventLink(
                eventData.link,
                [candidate.link, candidate.extraLinks, eventData.extraLinks]
            ) || eventData.link || candidate.link;

            const mergedExtraLinks = mergeExtraLinks(
                candidate.extraLinks,
                JSON.stringify([
                    ...(candidate.link && candidate.link !== preferredLink ? [{ label: isFpcUrl(candidate.link) ? 'Ficha Homologação FPC' : 'Página da Prova', link: candidate.link }] : []),
                    ...(eventData.link && eventData.link !== preferredLink ? [{ label: isFpcUrl(eventData.link) ? 'Ficha Homologação FPC' : 'Página da Prova', link: eventData.link }] : [])
                ])
            );

            const mergedData = {
                ...mergeMinimalClassification(candidate, eventData, options),
                ...mergedListing(candidate,eventData),
                source: mergeSources(candidate.source, eventData.source),
                link: preferredLink,
                ...(mergedExtraLinks ? { extraLinks: mergedExtraLinks } : {})
            };
            const dateRevised = Number(new Date(candidate.sortDate)) !== Number(new Date(mergedData.sortDate));
            const updated = await prisma.event.update({
                where: { id: candidate.id },
                data: { ...mergedData, ...verification }
            });
            return report({ action: 'merged', matchedWith: candidate.id, editionAlias: aliases.length === 1, event: updated, dateRevised });
        }
    }

    // 3. Se não houver correspondência, cria novo registo
    const created = await prisma.event.create({ data: { ...eventData, ...verification } });
    return report({ action: 'created', event: created });
}
