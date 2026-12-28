import {federationIdentities,matchesFederation} from './federationMatch.js';
import {matchingLocality} from './publishedVenue.js';

// Public links reviewed 2026-12-28. These links are not a licence to crawl
// the sites. No address, course or fee is inferred from a linked document.
const cabreiraBase = 'https://cabreirasolutions.com/evento/';
const cabreira = slug => cabreiraBase+slug+'/';
export const references = {
    // Two reports of the club's announcement, from the same local publication.
    // https://www.imediato.pt/penafiel-recebe-o-campeonato-nacional-de-ciclocrosse-de-2027/
    penafiel: { day:'2027-01-09',end:'2027-01-10',venue:'Parque da Cidade de Penafiel, Penafiel',
        url:'https://www.imediato.pt/inscricoes-abertas-para-a-coroacao-dos-novos-campeoes-nacionais-de-ciclocrosse-em-penafiel/' },
    albufeira: { day:'2027-01-28',end:'2027-01-31',url:cabreira('racenature-albufeira-2027') },
    algarveGF: { day:'2027-02-20',url:cabreira('algarve-granfondo-2027') },
    leiriaGF: { day:'2027-02-27',end:'2027-02-28',url:cabreira('granfondo-leiria-region') },
    torres: { day:'2027-04-18',url:cabreira('granfondo-torres-vedras') },
    tomar: { day:'2027-05-23',url:cabreira('granfondo-medio-tejo-2027') },
    paredes: { day:'2027-07-25',url:cabreira('granfondo-paredes-2027') },
    redondo: { day:'2027-10-10',url:cabreira('granfondo-serra-dossa-2027') },
    arrabida: { day:'2027-03-14',url:'https://ciclismosetubal.pt/calendario/b7fb27da-5893-414d-9278-52388fd8bd28' },
    // Locality and venue confirmed in the event announcement and in the press.
    // https://www.opraticante.pt/muito-ciclismo-muitas-novidades-em-2027/
    anadia: { day:'2027-07-12',end:'2027-07-18',venue:'Velódromo Nacional, Sangalhos, Anadia',
        url:'https://www.fpciclismo.pt/noticia/calendarios-2027-nova-epoca-traz-mais-competicao-e-varias-novidades' },
    algarveTour: { day:'2027-02-17',end:'2027-02-21',check:true,
        url:'https://voltaaoalgarve.com/pt/joao-almeida-confirmado-na-53-a-volta-ao-algarve/' },
    ixs: { day:'2027-04-09',end:'2027-04-11',check:true,
        url:'https://www.ixsdownhillcup.com/en/vorschau-rennkalender-2027' },
};

// These are competition venues, not street addresses or race starts.
// Only refine a bare town. New source data and organizer corrections win.
export function reviewedVenue(event){
    if(event.source!=='FPC'||!event.sortDate)return null;
    for(const key of ['penafiel','anadia']){
        const {day,end,venue}=references[key];
        if(event.sortDate.startsWith(day) && (!event.regiao||event.regiao===event.distrito) &&
            matchesFederation(event,key,day,end))return venue;
    }
    return null;
}

export function editionReference(event) {
    if (!event?.source?.includes('FPC') || !event.sortDate) return null;
    const day=event.sortDate instanceof Date ? event.sortDate.toISOString().slice(0,10) : String(event.sortDate).slice(0,10);
    for(const [key,ref] of Object.entries(references)){
        if(ref.day!==day || ref.url===event.link)continue;
        if(ref.check){
            const age=Date.now()-Date.parse(event.reviewedReference?.checkedAt);
            if(event.reviewedReference?.key!==key || !(age>=0&&age<9*86400000))continue;
        }
        if(ref.url.startsWith(cabreiraBase) && !event.source.split(/,\s*/).includes('Cabreira'))continue;
        const distrito=ref.venue && event.distrito===ref.venue ? federationIdentities[key].town : matchingLocality(event);
        if(matchesFederation({...event,distrito},key,ref.day,ref.end))return ref.url;
    }
    return null;
}
