import {translateTag} from './formatters.js';

// Keep proper names and sponsorship intact. Only describe formats and
// categories for which the published title supplies evidence.
const labels=[
    [/\bpasseio\b.*\b(?:btt|mtb)\b.*\bfeminin[oa]s?\b/i,["Women's MTB ride",'Ruta BTT femenina','Randonnée VTT féminine']],
    [/\bpasseio\b.*\b(?:btt|mtb)\b/i,['MTB ride','Ruta BTT','Randonnée VTT']],
    [/\b(?:maratona|raid)\s+(?:de\s+)?btt\b/i,['MTB marathon','Maratón BTT','Marathon VTT']],
    [/\bcampeonatos?\s+naciona(?:l|is)\b/i,['National championships','Campeonato nacional','Championnats nationaux']],
    [/\btaça\s+de\s+portugal\b/i,['Portuguese Cup','Copa de Portugal','Coupe du Portugal']],
    [/\btaça\s+regional\b/i,['Regional cup','Copa regional','Coupe régionale']],
    [/\bcampeonatos?\s+regiona(?:l|is)\b/i,['Regional championships','Campeonato regional','Championnats régionaux']],
    [/\bcontra[\s-]?relógio\b/i,['Time trial','Contrarreloj','Contre-la-montre']],
    [/\b(?:passeio|cicloturismo)\b/i,['Leisure ride','Ruta cicloturista','Randonnée cycliste']],
];
export function eventLabel(event,discipline,language) {
    const sport=translateTag(discipline,language)||'';
    const index=['en','es','fr'].indexOf(language);
    if(index<0)return sport;
    const kind=labels.find(([pattern])=>pattern.test(event.title))?.[1][index];
    if(!kind)return sport;
    if(!sport||kind.toLowerCase().includes(sport.toLowerCase())||discipline==='Passeio / Lazer')return kind;
    return sport+' · '+kind;
}
export function eventSearchLabels(event,discipline){
    return ['en','es','fr'].map(language=>eventLabel(event,discipline,language)).join(' ');
}
