import { hasNationalChampionshipTitle, isOfficialNationalChampionship, getEventDisciplineFamilies } from '../../utils/eventClassifier.js';
import { eventDateDisplay } from '../../utils/eventDateDisplay.js';

/**
 * Utilitários de normalização e comparação de eventos desportivos entre fontes (FPC, Cabreira, StopAndGo, etc.)
 */

export function normalizeText(text) {
    if (!text) return '';
    return text
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '') // remove acentos
        .replace(/\b(20\d\d)\b/g, '') // remove anos (2024, 2025, 2026, 2027)
        .replace(/\b(\d+)[ºª\.]?\b/g, '') // remove edições (1º, 2ª, 10.)
        .replace(/\b(i|ii|iii|iv|v|vi|vii|viii|ix|x|xi|xii)\b/g, '') // numeração romana
        .replace(/\b(edicao|prova|grande|premio|circuito|passeio|maratona|meia|mini|open)\b/g, '') // palavras genéricas
        .replace(/\b(de|do|da|dos|das|em|na|no|o|a|os|as|e)\b/g, '') // stop words
        .replace(/[^a-z0-9]/g, ' ') // caracteres especiais
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Calcula o coeficiente de similaridade de Dice / Jaccard baseado em tokens (palavras-chave)
 */
export function calculateTokenSimilarity(str1, str2) {
    const norm1 = normalizeText(str1);
    const norm2 = normalizeText(str2);

    if (!norm1 || !norm2) return 0;
    if (norm1 === norm2) return 1;

    const tokens1 = new Set(norm1.split(' ').filter(t => t.length > 2));
    const tokens2 = new Set(norm2.split(' ').filter(t => t.length > 2));
    
    const originalSize = tokens1.size + tokens2.size;

    if (tokens1.size === 0 || tokens2.size === 0) return 0;

    let intersectionCount = 0;
    for (const t of tokens1) {
        if (tokens2.has(t)) {
            intersectionCount++;
            tokens2.delete(t);
        } else {
            // Verificar sub-palavras ou radicais (ex: "geres" e "geres")
            for (const t2 of tokens2) {
                if (t.includes(t2) || t2.includes(t)) {
                    intersectionCount += 0.8;
                    tokens2.delete(t2);
                    break;
                }
            }
        }
    }

    const similarity = (2 * intersectionCount) / originalSize;
    return Math.min(1, Math.max(0, similarity));
}

export function hasIncompatibleDisciplines(a,b) {
    const sports=event=>getEventDisciplineFamilies(event).filter(value=>!['Passeio / Lazer','Outros'].includes(value));
    const first=sports(a),second=sports(b);
    return first.length>0&&second.length>0&&!first.some(value=>second.includes(value));
}

/**
 * Verifica se dois eventos representam a mesma prova no mundo real
 */
export function isSameEvent(existingEvent, candidateEvent) {
    if (!existingEvent || !candidateEvent) return false;
    if ([existingEvent, candidateEvent].some(event => event.source?.includes('Quarentena'))) return false;

    // 1. Verificação de ID direto
    if (existingEvent.id && existingEvent.id === candidateEvent.id) return true;
    // Similarity never decides between two different dates. Postponements,
    // confirmed weekend ranges and page identities are resolved separately.
    const left = eventDateDisplay(existingEvent), right = eventDateDisplay(candidateEvent);
    if (!left.start || left.start !== right.start || left.end !== right.end ||
        new Date(existingEvent.sortDate).getTime() !== new Date(candidateEvent.sortDate).getTime()) return false;
    if (hasIncompatibleDisciplines(existingEvent,candidateEvent)) return false;
    if(existingEvent.sortDate&&candidateEvent.sortDate&&
        new Date(existingEvent.sortDate).getUTCFullYear()!==new Date(candidateEvent.sortDate).getUTCFullYear())return false;

    // A spelling-only correction must not duplicate the same official cup round.
    // Keep round numbers, categories, exact day and venue; never use fuzzy FPC matches.
    if (existingEvent.source?.includes('FPC') && candidateEvent.source?.includes('FPC')) {
        const literal = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
        const a = literal(existingEvent.title), b = literal(candidateEvent.title);
        const canonical = value => value.replace(/\bciclocrosse\b/g,'ciclocross');
        const placeA = literal(existingEvent.details || existingEvent.distrito);
        const placeB = literal(candidateEvent.details || candidateEvent.distrito);
        const day = event => { const date = new Date(event.sortDate); return event.sortDate && Number.isFinite(date.getTime()) ? date.toISOString().slice(0,10) : null; };
        if (a !== b && canonical(a) === canonical(b) && placeA && placeA === placeB && day(existingEvent) && day(existingEvent) === day(candidateEvent)) return true;
    }

    // 2. Se ambos os eventos vêm da FPC (IDs começam por fpc-), são linhas oficiais distintas
    if (existingEvent.id?.startsWith('fpc-') && candidateEvent.id?.startsWith('fpc-')) {
        return false;
    }
    if (existingEvent.source?.includes('FPC') && candidateEvent.source?.includes('FPC')) {
        const officialTitle = title => (title || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
        if (officialTitle(existingEvent.title) !== officialTitle(candidateEvent.title)) {
            // An organizer can rename an open ride already combined with FPC.
            // The exact dated source event page is stronger than fuzzy names;
            // two separate FPC rows were already rejected immediately above.
            const pages = event => {
                let extras=event.extraLinks||[];
                if(typeof extras==='string'){try{extras=JSON.parse(extras);}catch{extras=[];}}
                return [event.link,...(Array.isArray(extras)?extras.map(item=>item?.link):[])].flatMap(link=>{try {
                    const url=new URL(link);
                    const host=url.hostname.replace(/^www\./,'');
                    const path=url.pathname.replace('/eventos/info/','/eventos/');
                    if (!['stopandgo.net','cabreirasolutions.com','apedalar.pt','recordepessoal.pt'].includes(host) || !/^\/(?:events|eventos?)\/[^/]+\/?$/.test(path)) return [];
                    return [host+path.replace(/\/$/,'')];
                } catch {return [];}});
            };
            const day=event=>event.sortDate&&Number.isFinite(new Date(event.sortDate).getTime())?new Date(event.sortDate).toISOString().slice(0,10):null;
            const firstPages=pages(existingEvent),secondPages=pages(candidateEvent);
            const linkedRide=existingEvent.ambito==='Prova Aberta'&&candidateEvent.ambito==='Prova Aberta'&&firstPages.some(page=>secondPages.includes(page))&&day(existingEvent)&&day(existingEvent)===day(candidateEvent);
            if (!linkedRide) return false;
            return true;
        }
    }

    const championship1 = isOfficialNationalChampionship(existingEvent) || hasNationalChampionshipTitle(existingEvent.title);
    const championship2 = isOfficialNationalChampionship(candidateEvent) || hasNationalChampionshipTitle(candidateEvent.title);
    if (championship1 !== championship2) return false;
    if (championship1 && championship2) {
        const format = title => (title || '').toLowerCase().match(/\b(xco|xce|xcc|xcm|xcr|fundo|cri|itt|circuito)\b/)?.[1]?.replace('itt', 'cri');
        const format1 = format(existingEvent.title);
        const format2 = format(candidateEvent.title);
        if (format1 && format2 && format1 !== format2) return false;
    }

    // 3. Campeonatos vs Taças: NUNCA fundir um Campeonato Nacional com uma Taça de Portugal
    const t1 = (existingEvent.title || '').toLowerCase();
    const t2 = (candidateEvent.title || '').toLowerCase();
    const isCamp1 = t1.includes('campeonato') || existingEvent.ambito === 'Campeonato Nacional';
    const isCamp2 = t2.includes('campeonato') || candidateEvent.ambito === 'Campeonato Nacional';
    const isTaca1 = t1.includes('taca') || t1.includes('taça') || existingEvent.ambito === 'Taça de Portugal';
    const isTaca2 = t2.includes('taca') || t2.includes('taça') || candidateEvent.ambito === 'Taça de Portugal';

    if ((isCamp1 && !isCamp2 && isTaca2) || (isCamp2 && !isCamp1 && isTaca1)) {
        return false;
    }

    // 4. Etapas ou Rondas numeradas (#1, #2, #3, etc.) não devem ser fundidas entre si
    const roundMatch1 = t1.match(/#(\d+)|etapa\s*(\d+)|prova\s*(\d+)/i);
    const roundMatch2 = t2.match(/#(\d+)|etapa\s*(\d+)|prova\s*(\d+)/i);
    if (roundMatch1 && roundMatch2) {
        const num1 = roundMatch1[1] || roundMatch1[2] || roundMatch1[3];
        const num2 = roundMatch2[1] || roundMatch2[2] || roundMatch2[3];
        if (num1 !== num2) return false;
    }
    const ordinalRound = title => title.match(/\b(\d+)\s*[ªºa.]\s*(?:taca|taça|etapa|prova|ronda)\b/i)?.[1];
    const ordinal1 = ordinalRound(t1), ordinal2 = ordinalRound(t2);
    if (ordinal1 && ordinal2 && ordinal1 !== ordinal2) return false;

    // Distinct formats and distinct source pages must not disappear because
    // generic names happen to have a high fuzzy similarity on the same weekend.
    const formats = title => title.match(/\b(xco|xce|xcc|xcm|xcr|cri|itt|cre|ttt)\b/i)?.[1]?.replace('itt','cri').replace('ttt','cre');
    const format1=formats(t1),format2=formats(t2);
    if(format1&&format2&&format1!==format2)return false;
    try {
        const a=new URL(existingEvent.link),b=new URL(candidateEvent.link);
        const sharedSource=(existingEvent.source||'').split(',').some(source=>(candidateEvent.source||'').split(',').map(s=>s.trim()).includes(source.trim()));
        if(sharedSource&&a.hostname.replace(/^www\./,'')===b.hostname.replace(/^www\./,'')&&a.pathname.replace(/\/$/,'')!==b.pathname.replace(/\/$/,''))return false;
    } catch { /* Missing URLs still use the conservative date/title checks below. */ }

    // Removing numbers or generic words for search used to collapse different
    // distances, categories and towns. Retain them when deciding what to write.
    const identity = text => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
        .toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
    const place = row => identity((row.details || row.distrito || '').split('|')[0]).replace(/ portugal$/, '');
    const town = place(existingEvent), other = place(candidateEvent);
    const title = row => identity(row.title).replace(new RegExp(' ' + left.year + '$'),'')
        .replace(/\b(grandfondo|gran fondo|gf)\b/g, 'granfondo');
    const first = title(existingEvent), second = title(candidateEvent);
    if (!first || !second) return false;
    if (town && other && town !== other) {
        // A combined record can also list the finish town of a stage race.
        return first === second && !left.singleDay && [existingEvent,candidateEvent].every(row => row.source?.includes('FPC')) &&
            (town.startsWith(other + ' e ') || other.startsWith(town + ' e '));
    }
    if (first === second) return true;
    if (!town || town !== other || ['a definir','portugal','todos'].includes(town)) return false;
    const tokens = value => value.split(' ').filter(word => !['de','do','da','dos','das'].includes(word)).sort().join(' ');
    return tokens(first) === tokens(second);
}
