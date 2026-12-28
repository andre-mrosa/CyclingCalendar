import { federationIdentities, matchesFederation, startSources } from '../app/lib/federationMatch.js';
import { withRaceDay } from '../app/lib/merging/raceWeekend.js';
import { eventDateDisplay } from '../app/utils/eventDateDisplay.js';
import { validDay } from '../app/utils/raceFacts.js';
import { references } from '../app/lib/editionReferences.js';

// Direct, individually reviewed organizer pages only. Neither external links
// from FPC nor links submitted by users are used as network destinations.
export const organizerPages = [
    ...Object.entries(references).filter(([,ref])=>ref.check).map(([parser,ref])=>({parser,...ref})),
    { parser:'figueira', url:'https://figueirachampionsclassic.com/roadbook' },
    { parser:'gravel114', day:startSources.gravel114.day, url:startSources.gravel114.url,
        secondUrl:startSources.gravel114.programme },
];

// Only verify which edition the announcement describes. A route mentioned
// in an old photo caption, or the dates of a different round, prove nothing.
export function confirmsReference(key,{title,text}){
    if(/(?:verschoben|abgesagt|cancelamento|adiamento|rescheduled|moved to|date change)/iu.test(text))return false;
    if(key==='algarveTour')return title.endsWith('Volta ao Algarve') &&
        !!unique(text,/A 53\.ª Volta ao Algarve realiza-se de 17 a 21 de fevereiro de 2027\./giu) &&
        !!unique(text,/entre 17 e 21 de fevereiro de 2027/giu);
    if(key==='ixs')return title==='iXS Downhill Cup - Preview Race Calendar 2027' &&
        !!unique(text,/EDC Race Calendar 2027 - iXS European Downhill Cup EDC #1 Santiago de Besteiros/giu) &&
        !!unique(text,/the event will take place in Santiago de Besteiros, Portugal/giu);
    return false;
}

export function federationPlan(rows, sources, today) {
    const candidates = rows.map(withRaceDay).filter(r => r.source?.split(/,\s*/).includes('FPC') &&
        !/Quarentena/.test(r.source) && eventDateDisplay(r).start >= today);
    const matches = new Map(), conflicts = [];
    for (const source of sources) {
        const {parser, day, end, eventId} = source;
        if (!Object.hasOwn(federationIdentities,parser)) continue;
        const eligible = candidates.filter(e => matchesFederation(e,parser,day || eventDateDisplay(e).start,end));
        // A pre-reviewed target must itself match. Without a reviewed ID,
        // neither an ambiguous match nor a neighbouring date is acceptable.
        const known = eventId && rows.some(r=>r.id===eventId);
        const target = known ? eligible.find(e => e.id === eventId) : eligible.length === 1 && eligible[0];
        if (!target) {
            if (eligible.length || known) conflicts.push(parser);
            continue;
        }
        matches.set(parser,{...source,day:day || eventDateDisplay(target).start,eventId:target.id});
    }
    return { matches, conflicts, candidates:candidates.length };
}

const unique = (text,pattern) => {
    const hits = [...text.matchAll(pattern)];
    return hits.length === 1 ? hits[0] : null;
};
const months = 'janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro'.split(' ');

// Check both repeated edition headings and both endpoints of the distance
// column. A symbolic start, meeting point and the real km zero are distinct.
export function roadbook({title,text,tables},day) {
    if (!validDay(day) || !title.startsWith('Roadbook '+day.slice(0,4)+' | Figueira Champions Classic') ||
        !text.includes('Clássica Figueira Champions Classic') || tables.length !== 1) return null;
    const dates = [...text.matchAll(/\b(\d{1,2}) ([a-zç]+) (20\d\d)\b/giu)];
    if (dates.length !== 2 || dates.some(([,d,m,y]) => y!==day.slice(0,4) ||
        +d!==+day.slice(8) || months.indexOf(m.toLowerCase())+1!==+day.slice(5,7))) return null;
    const distance = unique(text,/\bDistância (\d{1,3}(?:,\d)?) KM (\d{1,3}(?:,\d)?) KM -/gi);
    const [table] = tables;
    const starts = table.filter(r => /^Partida Real \/ Km 0:/i.test(r[2]));
    const finishes = table.filter(r => /^Meta FINAL\b/i.test(r[2]));
    if (!distance || distance[1]!==distance[2] || starts.length!==1 || finishes.length!==1 ||
        table.indexOf(starts[0])>=table.indexOf(finishes[0]) || table[0][4]!=='» Km' || table[0][6]!=='Km »' ||
        starts[0][6]!==distance[1] || finishes[0][4]!==distance[1] || finishes[0][6]!=='0,0') return null;
    const km=Number(distance[1].replace(',','.'));
    return km>0 ? {routes:[{km}]} : null;
}

export function startConfirmed(key, page, programme) {
    const {title,text} = page;
    if (/partida (?:alternativa|provisória)|alteração (?:da partida|do local de partida)|partida a (?:definir|confirmar)/iu.test(text)) return false;
    if (key==='gravel114') {
        const start = unique(text,/partida oficial\b/giu);
        return Boolean(start && title==='Regulamento 2027 · 114 Gravel Race' &&
            /partida em Elvas \(Portugal\) e meta em Badajoz \(Espanha\)/i.test(text) &&
            /Programa oficial 2027.{1,1400}Domingo, 7 de março · dia de prova:.{0,180}09:00 \(PT\) partida oficial do Museu Militar de Elvas · chegada a Badajoz/iu.test(text) &&
            programme?.title.endsWith('março 2027 · 114 Gravel Race') &&
            /Domingo 7 de março 2027 Dia de corrida · partida em Elvas \(PT\).{1,900}Acesso ao Museu Militar.{1,350}09:00[–-]09:30 · Partida UGWS [–-] 114 Gravel Race/iu.test(programme.text));
    }
    if (key==='viana') return Boolean(unique(text,/Viana Granfondo 2027 terá início às \d+h de domingo 14 de março, em Viana do Castelo \(Av\. de Figueiredo - Praia Norte\), acabando na mesma localidade/giu));
    return false;
}
