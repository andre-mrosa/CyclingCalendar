import { eventDateDisplay } from './eventDateDisplay.js';
export function hasNationalChampionshipTitle(title = '') {
    const text = title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return !/\b(?:inter[ -]?)?regiona(?:l|is)\b/.test(text) &&
        /\b(?:campeonatos?\s+(?:naciona(?:l|is)|de\s+portugal)|camp\.\s*naciona(?:l|is)|cn\b)/.test(text);
}

export function isOfficialNationalChampionship(event) {
    const isFPC = (event.source || '').split(',').some(source => source.trim() === 'FPC');
    // Only titles and the FPC class column establish championship status.
    // Descriptions often advertise a separate championship on the same weekend.
    const eventClass = (event.details || '').split('|').pop().trim();
    return isFPC && (hasNationalChampionshipTitle(event.title) || /^(?:(?:BTT\s+)?(?:XCO|XCM|XCC|XCE|XCR|DHI|Enduro|Pista|BMX)\s+)?CN$/i.test(eventClass));
}

export function isStageRace(event) {
    if (!event) return false;
    const title = (event.title || '').toLowerCase();
    // Championship weekends span categories/disciplines, not race stages.
    if (hasNationalChampionshipTitle(title)) return false;
    const dates = eventDateDisplay(event);
    // A one-day GP or cycling tour is not a multi-stage race merely by name.
    if (dates.start && dates.end === dates.start) return false;
    // A verified total across stages also covers races crossing a month boundary.
    if (dates.start && dates.end > dates.start && event.raceFacts?.day === dates.start &&
        event.raceFacts.routes?.some(route => route.kind === 'total')) return true;
    const details = (event.details || '').toLowerCase();
    const rawDate = (event.date || '').toLowerCase();
    const programa = (event.programa || '').toLowerCase();

    // 1. Explicit multi-stage keywords in title or details
    const stageKeywords = [
        'etapa', 'etapas', 'por etapas', 'stage race', 'stages',
        'volta a ', 'volta ao ', 'volta à ', 'volta de ', 'volta ao concelho',
        'gp ', 'g.p.', 'grande prémio', 'grande premio',
        'challenge', '2 dias de', '3 dias de', '4 dias de', '5 dias de',
        'two days', 'three days', 'multi-stage'
    ];
    if (stageKeywords.some(k => title.includes(k) || details.includes(k)) &&
        ((dates.start && dates.end > dates.start) || /por etapas|stage race|multi-stage/.test(title + ' ' + details))) {
        return true;
    }

    // 2. Explicit stages mentioned in programa (e.g. "1ª Etapa" and "2ª Etapa" or "Prólogo")
    if (programa && programa.length > 40) {
        const hasStage1 = /etapa\s*1|1[ªa]\s*etapa|pr[óo]logo/i.test(programa);
        const hasStage2 = /etapa\s*2|2[ªa]\s*etapa/i.test(programa);
        if (hasStage1 && hasStage2) {
            return true;
        }
    }

    // 3. Multi-day span >= 3 days (e.g., "15 a 19 JUL")
    const rangeMatch = rawDate.match(/(\d{1,2})\s*(?:[a-zà-ú]{3,9})?\s*(?:a|-|e|até)\s*(\d{1,2})\s+([a-zà-ú]{3,9})/i);
    if (rangeMatch) {
        const d1 = parseInt(rangeMatch[1], 10);
        const d2 = parseInt(rangeMatch[2], 10);
        if (!isNaN(d1) && !isNaN(d2) && d2 > d1) {
            const diffDays = d2 - d1;
            const isGranfondoOrCup = /granfondo|mediofondo|minifondo|taça|taca|maratona|xco|xcm|dhi|enduro/i.test(title);
            if (!isGranfondoOrCup && diffDays >= 2) {
                return true;
            }
            if (diffDays >= 3) {
                return true;
            }
        }
    }

    return false;
}

export function getEventDiscipline(eventOrTitle, details = '') {
    return getEventRaceTypes(eventOrTitle, details)[0] || '';
}

export function getEventCategories(event) {
    let categories = event.escaloes || [];
    if (typeof categories === 'string') { try { categories = JSON.parse(categories); } catch { categories = []; } }
    if (!Array.isArray(categories)) categories = [];
    // FPC 2026 road calendar: 1.17/2.17 are Sub17 (Cadetes), not Masters.
    // https://www.fpciclismo.pt/prova/prova-estrada
    const eventClass = (event.details || '').split('|').pop().trim();
    if (event.source?.split(',').some(source => source.trim() === 'FPC') && /^[12]\.17$/.test(eventClass)) {
        return ['Sub-17 (Cadetes)', ...categories.filter(value => value === 'Femininas')];
    }
    return [...new Set(categories.map(value => value === 'Geral / Aberto' ? 'Todos (Aberto)' : value))];
}

export function publishedEventCategories(text = '') {
    const value = text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const result = [];
    for (const [pattern, label] of [[/\b(?:sub[- ]?15|juvenis)\b/,'Sub-15 (Juvenis)'],
        [/\b(?:sub[- ]?17|cadetes?)\b/,'Sub-17 (Cadetes)'], [/\b(?:sub[- ]?19|juniores?)\b/,'Sub-19 (Juniores)'],
        [/\bsub[- ]?23\b/,'Sub-23'], [/\belites?\b/,'Elite'], [/\b(?:masters?|veteranos?)\b/,'Masters / Veteranos'],
        [/\b(?:feminin[oa]s?|feminas?)\b/,'Femininas'], [/\bescolas\b/,'Escolas']]) if (pattern.test(value)) result.push(label);
    return result;
}

export const RACE_TAXONOMY = [
    {
        discipline: 'Estrada',
        specialities: ['Estrada Fundo', 'Estrada Circuito', 'Estrada CRI / ITT', 'Estrada CRE / TTT', 'Granfondo']
    },
    {
        discipline: 'BTT',
        specialities: ['BTT XCO', 'BTT XCM / Maratona', 'BTT XCC', 'BTT XCE', 'BTT XCR', 'BTT DHI / DHU', 'BTT Enduro']
    },
    { discipline: 'Gravel', specialities: [] },
    { discipline: 'Ciclocrosse', specialities: [] },
    { discipline: 'Pista', specialities: [] },
    { discipline: 'BMX', specialities: [] },
    { discipline: 'Paraciclismo', specialities: [] },
    { discipline: 'Passeio / Lazer', specialities: [] },
    { discipline: 'E-Sports', specialities: [] }
];

export function getRaceTypeFamily(raceType = '') {
    const group = RACE_TAXONOMY.find(item => item.discipline === raceType || item.specialities.includes(raceType));
    if (group) return group.discipline;
    if (raceType.startsWith('Estrada')) return 'Estrada';
    if (raceType.startsWith('BTT')) return 'BTT';
    return raceType;
}

import { getCuratedDiscipline } from './curatedDisciplines.js';

/**
 * Returns every speciality represented by an event. This is intentionally an
 * array: championship weekends can legitimately contain XCO and XCC, or CRI
 * and Fundo, and must be discoverable through either speciality.
 */
export function getEventRaceTypes(eventOrTitle, details = '') {
    let title = '';
    let det = '';
    let existingTag = '';
    let description = '';

    if (typeof eventOrTitle === 'object' && eventOrTitle !== null) {
        title = eventOrTitle.title || '';
        det = eventOrTitle.details || '';
        existingTag = eventOrTitle.tag || '';
        description = eventOrTitle.description || '';
    } else {
        title = String(eventOrTitle || '');
        det = String(details || '');
    }

    // Brand fallbacks help neutral names, but must never override an explicit
    // discipline or speciality in a newly published title.
    const curated = getCuratedDiscipline(title, typeof eventOrTitle === 'object' ? eventOrTitle.id || '' : '');
    const explicitTitle = /\b(gravel|btt|mtb|xco|xcm|xcc|xce|xcr|dhi|dhu|enduro|downhill|pista|bmx|paraciclismo|estrada|granfondo|grandfondo)\b|ciclocross/i.test(title);
    if (curated && !explicitTitle) {
        return [curated];
    }

    // Known road classes from the FPC road calendar. A numeric prefix alone
    // never establishes the discipline (2.x also includes road stage races).
    const eventClass = det.split('|').pop().trim();
    if (typeof eventOrTitle === 'object' && eventOrTitle?.source?.split(',').some(source => source.trim() === 'FPC') && /^[12]\.(12|14|17|19)$/.test(eventClass)) return ['Estrada'];
    const titleText = title
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
    const text = `${title} ${det} ${existingTag}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
    const extendedText = `${text} ${description
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')}`;
    const types = [];
    const add = value => {
        if (!types.includes(value)) types.push(value);
    };

    const explicitBtt = /\b(btt|mtb|xco|xcm|xcc|xce|xcr|dhi|dhu|enduro|downhill)\b/.test(titleText);
    if (!explicitBtt && /\bgravel\b/.test(titleText)) return ['Gravel'];
    if (!explicitBtt && /granfondo|grandfondo|gran\s+fondo|mediofondo|minifondo/.test(titleText)) return ['Granfondo'];

    if (/\bxco\b/.test(extendedText)) add('BTT XCO');
    if (/\bxcm\b|maratona\s+(?:de\s+)?btt|meia[- ]maratona\s+(?:de\s+)?btt|raid\s+btt/.test(extendedText)) add('BTT XCM / Maratona');
    if (/\bxcc\b/.test(extendedText)) add('BTT XCC');
    if (/\bxce\b/.test(extendedText)) add('BTT XCE');
    if (/\bxcr\b/.test(extendedText)) add('BTT XCR');
    if (/\b(dhi|dhu|downhill)\b/.test(extendedText)) add('BTT DHI / DHU');
    if (/\benduro\b/.test(extendedText)) add('BTT Enduro');
    if (/\b(urban\s*race|resistencia\s*urbana|resistência\s*urbana)\b/.test(extendedText)) add('BTT XCO');
    if (types.length > 0) return types;

    // Standalone disciplines take precedence over generic words such as
    // "circuito" (e.g. "Circuito Nacional de Gravel").
    if (/\bgravel\b/.test(titleText) || (/\bgravel\b/.test(extendedText) && !/\bbtt\b|\bmtb\b/.test(extendedText))) return ['Gravel'];
    if (/ciclocross|ciclo-cross|\bcx\b/.test(extendedText)) return ['Ciclocrosse'];
    const isTrack = /\bpista\b|velodromo/.test(text);
    const isParacycling = /paraciclismo/.test(text);
    if (isTrack || isParacycling) {
        if (isTrack) add('Pista');
        if (isParacycling) add('Paraciclismo');
        return types;
    }
    if (/\bbmx\b|pump\s+track/.test(extendedText)) return ['BMX'];
    if (/ciclismo\s+virtual|e-sports|esports/.test(text)) return ['E-Sports'];
    if (/granfondo|grandfondo|gran\s+fondo|mediofondo|minifondo/.test(text)) return ['Granfondo'];

    // A format/name such as "maratona" or "trilhos" cannot override an
    // explicitly published Gravel, Granfondo, track or other discipline.
    if (/\b(trilhos?|raid|geotour|bike\s*challenge|racenature|race\s*nature|transportugal|iron\s*rider|gps\s*epic|maratona|meia[- ]maratona)\b/.test(extendedText) && !/\bestrada\b/.test(text)) return ['BTT XCM / Maratona'];

    if (/\bbtt\b|\bmtb\b|mountain\s*bike|\burban\s*race\b|\bresist[eê]ncia\b|\btrilhos?\b|\braid\b|\bgeotour\b|\bbike\s*challenge\b|\bracenature\b|\btransportugal\b/.test(extendedText)) return ['BTT'];

    if (/\bcri\b|\bitt\b|contra[- ]?relogio\s+individual|individual\s+time\s+trial/.test(text)) add('Estrada CRI / ITT');
    if (/\bcre\b|\bttt\b|contra[- ]?relogio\s+por\s+equipas|team\s+time\s+trial/.test(text)) add('Estrada CRE / TTT');
    if (/\bcircuito\b|criterium|criterio/.test(text)) add('Estrada Circuito');
    if (/\bfundo\b|road\s+race/.test(text)) add('Estrada Fundo');
    if (types.length > 0) return types;

    if (/\bestrada\b/.test(text)) return ['Estrada'];

    const storedFamily = getRaceTypeFamily(existingTag);
    if (RACE_TAXONOMY.some(group => group.discipline === storedFamily)) return [storedFamily];
    if (/passeio|cicloturismo|cicloturistas?|turismo\s+em\s+bicicleta|\brota\b/.test(titleText)) return ['Passeio / Lazer'];

    return [];
}

export function getEventRaceType(eventOrTitle, details = '') {
    return getEventRaceTypes(eventOrTitle, details)[0];
}

export function getEventDisciplineFamilies(eventOrTitle, details = '') {
    return [...new Set(getEventRaceTypes(eventOrTitle, details).map(getRaceTypeFamily).filter(Boolean))];
}
