// Read the published venue field only. No geocoding, title guesses or organiser addresses.
const district = /^(Aveiro|Beja|Braga|Bragança|Castelo Branco|Coimbra|Évora|Faro|Guarda|Leiria|Lisboa|Portalegre|Porto|Santarém|Setúbal|Viana do Castelo|Vila Real|Viseu)$/iu;
const street = /^(?:(?:Rua|Avenida|Praça|Largo|Alameda|Travessa|Praceta|Estrada|Rotunda|Av\.)\s+\S|EN\s*\d+)/iu;
const facility = /^(?:(?:Parque|Parking|Pavilhão|Estádio|Velódromo|Museu|Escola|Praia|Sede|Recinto de Festas|Sociedade (?:Filarmónica|Recreativa)|Quartel dos Bombeiros|Centro (?:Desportivo|de Ciclismo|Ciclismo))\s+\S|(?:Complexo Desportivo|Junta de Freguesia|Expotorres|Exposalão[–-]Multiusos)(?:\s|$))/iu;
const invalid = /[<>@|;?/\r\n]|https?:|www\.|\d{7}|(?:por|a) (?:confirmar|definir|anunciar|indicar|designar)|provisóri|secretariado|levantamento|inscriç|chegada|partidas? e |alternativ|\b(?:tbd|online|virtual|pendente|desconhecido)\b/iu;
export const locationKey = value => String(value || '').normalize('NFD').replace(/\p{M}/gu,'')
    .toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const isTown = s => /^[\p{L}][\p{L} .’'-]+$/u.test(s) && !/^(?:Portugal|Freguesia .* e Freguesia .*|Todos|Todas)$/iu.test(s)
    && !street.test(s) && !facility.test(s);

const origins = new Map([
    ['apedalar.pt',['Apedalar',/^\/eventos\/(?:info\/)?[^/]+\/?$/]],
    ['stopandgo.net',['Stop and Go',/^\/events\/[^/]+\/?$/]],
    ['recordepessoal.pt',['Recorde Pessoal',/^\/evento\/[^/]+\/?$/]],
    ['cabreirasolutions.com',['Cabreira',/^\/evento\/[^/]+\/?$/]],
]);

function sourceOf(event) {
    let url;
    try { url = new URL(event.link); } catch { return ''; }
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    const host = url.hostname.replace(/^www\./,'');
    if (host === 'fpciclismo.pt' && event.source === 'FPC') return 'FPC';
    const match = origins.get(host);
    return match && match[1].test(url.pathname) && event.source?.split(/,\s*/).includes(match[0]) ? match[0] : '';
}

export function publicVenue(event) {
    const raw = event.distrito;
    if (typeof raw !== 'string' || raw.length > 100 || invalid.test(raw) || /Quarentena/.test(event.source)) return null;
    const source = sourceOf(event);
    if (!source) return null;
    const parts = raw.split(',').map(p => p.trim());
    if (parts.some(p => !p)) return null;
    let [name, town, region] = parts;
    let road;
    if (parts.at(-1) === 'Portugal' && parts.length === 4 && street.test(parts[1]) && source !== 'FPC') {
        // Dedicated address in the source event's structured data.
        [name,road,town] = parts;
        region = undefined;
    } else if (source === 'FPC' || source === 'Cabreira' ||
        (source === 'Stop and Go' && event.startSource==='https://bikeservice.pt/event/viana-granfondo/regulamento-viana/') ||
        (source === 'Stop and Go' && event.source.split(/,\s*/).includes('Cabreira'))) {
        // The FPC locality column also includes venues in parentheses.
        const match = source === 'FPC' && raw.match(/^([^(),]+?)\s+\(([^(),]+)\)$/u);
        if (match) [,town,name] = match;
        else if(source==='FPC' && raw==='Velódromo Nacional, Sangalhos, Anadia'){
            town=parts.slice(1).join(', ');
            region=undefined;
        }
        else if (parts.length !== 2) return null;
    } else {
        if (source !== 'Apedalar' || !district.test(parts.at(-1))) return null;
        if (parts.length === 4 && (street.test(name) || facility.test(name)) && isTown(parts[1]) && isTown(parts[2])) {
            // Preserve both locality and municipality as published.
            town = parts[1] + ', ' + parts[2];
            region = parts[3];
        } else if (parts.length !== 3) return null;
    }
    const bikePark = source === 'FPC' && /^Bike Park \S/iu.test(name);
    if (!name || !town || !town.split(', ').every(isTown) || !(street.test(name) || facility.test(name) || bikePark)) return null;
    if ([event.title, town, region].some(value => locationKey(value) === locationKey(name))) return null;
    if (!road && street.test(name)) road = name;
    return { '@type':'Place', name, address:{ '@type':'PostalAddress',
        ...(road ? {streetAddress:road} : {}), addressLocality:town,
        ...(region ? {addressRegion:region} : {}), ...(region || parts.at(-1)==='Portugal' ? {addressCountry:'PT'} : {}) } };
}

// For an enriched record, match the same town used before the venue was
// published. Never replace an unrelated district with a broader region.
export function matchingLocality(event) {
    if (event.regiao && event.distrito && event.regiao !== event.distrito) {
        const town = publicVenue(event)?.address.addressLocality;
        if (town && locationKey(town) === locationKey(event.regiao.replace(/,\s*Portugal$/i,''))) return event.regiao;
    }
    return event.distrito;
}
