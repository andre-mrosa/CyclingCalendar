import { locationKey } from './publishedVenue.js';
import { eventDateDisplay } from '../utils/eventDateDisplay.js';
import { isCancelled } from '../utils/planning.js';

// Reviewed identities. Use only explicit aliases, never fuzzy name similarity,
// neighbouring dates or an address derived from the organizer's headquarters.
export const federationIdentities = {
    penafiel: {names:['Campeonato Nacional de Ciclocrosse'],town:'Penafiel',tag:'Ciclocrosse'},
    albufeira: {names:['Racenature Albufeira'],town:'Albufeira',tag:'BTT'},
    algarveGF: {names:['Algarve Granfondo'],town:'Lagos',tag:'Granfondo'},
    leiriaGF: {names:['Granfondo Leiria Region - Terras de Sicó'],town:'Pombal',tag:'Granfondo'},
    torres: {names:['Granfondo Torres Vedras'],town:'Torres Vedras',tag:'Granfondo'},
    tomar: {names:['Granfondo Médio Tejo','Grandfondo Médio Tejo'],town:'Tomar',tag:'Granfondo'},
    paredes: {names:['Granfondo Paredes'],town:'Paredes',tag:'Granfondo'},
    redondo: {names:['Granfondo Serra D’ossa'],town:'Redondo',tag:'Granfondo'},
    arrabida: {names:['Troféu Internacional da Arrábida'],town:'Arrábida',tag:'Estrada'},
    anadia: {names:['Campeonato Europeu de Pista - Sub19 e Sub23'],town:'Anadia',tag:'Pista'},
    algarveTour: {names:['Volta ao Algarve em Bicicleta'],town:'Algarve',tag:'Estrada'},
    ixs: {names:['iXS European Downhill Cup - Santiago de Besteiros'],town:'Bike Park Monte de São Marcos, Santiago de Besteiros',tag:'BTT DHI / DHU'},
    figueira: { names:['Figueira Champions Classic'], town:'Figueira da Foz', tag:'Estrada' },
    gravel114: { names:['114 Gravel Race'], town:'Elvas', tag:'Gravel' },
    viana: { names:['Viana Granfondo','Viana Granfondo by KTM'], town:'Viana do Castelo', tag:'Granfondo' },
    eurobec: { names:['Eurobec Granfondo'], town:'Elvas', tag:'Granfondo' },
    geres: { names:['Gerês Granfondo'], town:'Terras de Bouro', tag:'Granfondo' },
    masseiras: { names:['Raid das Masseiras'], town:'Póvoa de Varzim', tag:'BTT' },
    ourique: { names:['Alentejo Gravel','UCI Alentejo Gravel'], town:'Ourique', tag:'Gravel' },
    summer: { names:['Trans Madeira Summer'], town:'Madeira', tag:'' },
    autumn: { names:['Trans Madeira Autumn'], town:'Madeira', tag:'' },
};

export function matchesFederation(event, key, day, end = day) {
    if (typeof key !== 'string' || !Object.hasOwn(federationIdentities,key)) return false;
    const identity = federationIdentities[key];
    if (!identity || !event.date || !event.source?.split(/,\s*/).includes('FPC') ||
        /Quarentena/.test(event.source) || isCancelled(event) || (event.tag || '') !== identity.tag) return false;
    const dates = eventDateDisplay(event);
    if (!dates.start || dates.start !== day || dates.end !== end ||
        Number(new Date(event.sortDate)) !== Date.parse(day)) return false;
    const town = locationKey(event.distrito?.replace(/,\s*Portugal$/i,''));
    if (town !== locationKey(identity.town)) return false;
    const title = locationKey(event.title);
    return identity.names.some(name => title === locationKey(name) || title === locationKey(name+' '+day.slice(0,4)));
}

// Only sanctioned factual labels can leave the import pipeline. No raw text,
// registration links or organizer-provided URLs are read from the document.
export const startSources = {
    gravel114: { url:'https://114gravelrace.com/pt/regulamento/', day:'2027-03-07',
        programme:'https://114gravelrace.com/pt/programa-2/', name:'Museu Militar de Elvas' },
    viana: { url:'https://bikeservice.pt/event/viana-granfondo/regulamento-viana/', day:'2027-03-14',
        name:'Av. de Figueiredo - Praia Norte' },
};

export function confirmedStart(event, facts, today) {
    const key = facts?.startKey;
    if (typeof key !== 'string' || !Object.hasOwn(startSources,key) || facts.federationKey !== key) return null;
    const ref = startSources[key];
    const age = Date.parse(today) - Date.parse(facts.checkedAt);
    if (facts.origin !== 'primary' || facts.version !== 1 || facts.sourceUrl !== ref.url ||
        facts.day !== ref.day || facts.validThrough !== ref.day || today > ref.day ||
        !Number.isFinite(age) || age < -86400000 || age > 9*86400000 ||
        (ref.programme && facts.secondUrl !== ref.programme) || !matchesFederation(event,key,ref.day)) return null;
    return { location:ref.name+', '+federationIdentities[key].town, url:ref.url };
}
