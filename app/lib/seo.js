import { eventDateDisplay } from '../utils/eventDateDisplay.js';
import { eventPath } from './eventDiscovery.js';
import { isCancelled, lisbonWallClock } from '../utils/planning.js';

export const SITE_URL = 'https://www.cyclingcalendar.pt';
export const SITE_TITLE = 'Calendário de Ciclismo em Portugal | Cycling Calendar';
export const SITE_DESCRIPTION = 'Consulta datas, modalidades e localizações publicadas de provas de ciclismo: BTT, estrada, gravel e granfondos. Calendário independente com ligações às fontes.';
export const PUBLIC_PAGES = [
    ['/', SITE_TITLE, SITE_DESCRIPTION],
    ['/nacionais', 'Campeonatos Nacionais de Ciclismo | Cycling Calendar', 'Consulta as provas identificadas como Campeonatos Nacionais no calendário de ciclismo, com datas e ligações às fontes.'],
    ['/internacionais', 'Provas Internacionais de Ciclismo | Cycling Calendar', 'Consulta as provas classificadas como internacionais nas fontes reunidas pelo calendário. Confirma os detalhes na página de origem.'],
    ['/tacas', 'Taça de Portugal de Ciclismo | Cycling Calendar', 'Encontra as provas da Taça de Portugal de ciclismo por modalidade e data. Consulta os escalões publicados e confirma as inscrições na fonte.'],
    ['/regionais', 'Provas Regionais de Ciclismo | Cycling Calendar', 'Explora as provas regionais de ciclismo por data e associação. Consulta as localidades publicadas e acede à fonte de cada prova.'],
    ['/lazer', 'Granfondos, Passeios e Ciclismo de Lazer | Cycling Calendar', 'Descobre passeios, granfondos e outras provas de lazer. Compara datas e locais e confirma as condições de participação junto da organização.'],
    ['/ajuda', 'Ajuda | Cycling Calendar', 'Aprende a pesquisar provas de ciclismo, filtrar por modalidade, guardar favoritos e adicionar os eventos escolhidos ao Google Calendar.'],
    ['/contacto', 'Contacto | Cycling Calendar', 'Contacta a equipa do Cycling Calendar para sugerir melhorias, comunicar um erro na ficha de uma prova ou esclarecer dúvidas sobre os teus dados.'],
    ['/privacy-policy', 'Política de Privacidade | Cycling Calendar', 'Consulta a política de privacidade do Cycling Calendar. Sabe que dados tratamos, com quem os partilhamos e como exercer os teus direitos.'],
    ['/terms-of-service', 'Termos de Serviço | Cycling Calendar', 'Lê as condições de utilização do Cycling Calendar e das informações sobre provas. Consulta as responsabilidades do serviço e dos utilizadores.'],
];
export function pageMetadata(path, title, description) {
    const url = SITE_URL + path;
    return { title, description, alternates: { canonical: url },
        openGraph: { title, description, url, siteName: 'Cycling Calendar', locale: 'pt_PT', type: 'website',
            images: [{ url: SITE_URL + '/icon-512x512.png', width: 512, height: 512, alt: 'Cycling Calendar' }] },
        twitter: { card: 'summary', title, description, images: [SITE_URL + '/icon-512x512.png'] } };
}
export function eventDescription(event) {
    const dates=eventDateDisplay(event);
    const date = dates.start ? event.date : dates.precision==='month'?event.date+' (dia por confirmar)':'por confirmar na fonte';
    return `${event.title}. Data publicada: ${date}.${event.tag ? ` Modalidade indicada: ${event.tag}.` : ''} Consulta a fonte para confirmar local, inscrições e eventuais alterações.`;
}
export function eventMetaTitle(event) {
    const { start } = eventDateDisplay(event);
    const when = start ? ' · ' + start.split('-').reverse().join('/') : '';
    const title = event.title.trim();
    const branded = title + when + ' | Cycling Calendar';
    if (branded.length <= 65) return branded;
    if (title.length + when.length <= 65) return title + when;
    if (title.length <= 65) return title;
    return title.slice(0,64).replace(/\s+\S*$/, '').trimEnd() + '…';
}

// Only use a published, complete Portuguese venue. Neither district-only
// records nor the generic discipline covers establish where a race starts.
function publicVenue(event) {
    if (!event.source?.split(/,\s*/).includes('Apedalar') || !/^https:\/\/(www\.)?apedalar\.pt\/eventos\//.test(event.link)) return null;
    const parts = event.distrito?.split(',').map(p => p.trim()) || [];
    if (parts.length !== 3 || parts.some(p => !p || /confirmar|definir|anunciar|indicar|\?|https?:|@/i.test(p))) return null;
    const [venue, town, district] = parts;
    if (!/^(?:Rua|Avenida|Praça|Largo|Alameda|Travessa|Parque|Parking|Pavilhão|Estádio|Velódromo)\s+\S/i.test(venue)) return null;
    if (!/^(Aveiro|Beja|Braga|Bragança|Castelo Branco|Coimbra|Évora|Faro|Guarda|Leiria|Lisboa|Portalegre|Porto|Santarém|Setúbal|Viana do Castelo|Vila Real|Viseu)$/i.test(district)) return null;
    const street = /^(Rua|Avenida|Praça|Largo|Alameda|Travessa)\s/i.test(venue);
    return { '@type': 'Place', name: venue, address: { '@type': 'PostalAddress',
        ...(street ? { streetAddress: venue } : {}),
        addressLocality: town, addressRegion: district, addressCountry: 'PT' } };
}
export function eventPageStructuredData(event) {
    const page = { '@context': 'https://schema.org', '@type': 'WebPage',
        name: event.title, url: SITE_URL + eventPath(event), description: eventDescription(event), inLanguage: 'pt-PT' };
    const { start, end } = eventDateDisplay(event);
    const location = publicVenue(event);
    if (location && start && event.date && !isCancelled(event) && !/virtual|e-sports|adiad[ao]/i.test(event.title + ' ' + event.tag)) {
        page.mainEntity = { '@type': 'SportsEvent', name: page.name, url: page.url,
            startDate: start, endDate: end, location, sport: 'Ciclismo' };
    }
    return page;
}
export function itemListStructuredData(events, name) {
    return { '@context': 'https://schema.org', '@type': 'ItemList', name,
        itemListElement: events.map((event, index) => ({ '@type': 'ListItem', position: index + 1,
            name: event.title, url: SITE_URL + eventPath(event) })) };
}
export function filterUpcomingEvents(events, limit = 40, today = lisbonWallClock().slice(0, 10)) {
    return (events || []).map(event => ({ event, dates: eventDateDisplay(event) }))
        .filter(({ dates }) => (dates.end || dates.start || dates.periodEnd) >= today)
        .sort((a, b) => (a.dates.start||a.dates.periodEnd+'~').localeCompare(b.dates.start||b.dates.periodEnd+'~') || a.event.title.localeCompare(b.event.title, 'pt'))
        .slice(0, limit).map(({ event }) => event);
}
export const jsonLd = value => JSON.stringify(value).replace(/</g, '\\u003c');
