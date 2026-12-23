import { getEventDiscipline, getRaceTypeFamily } from './eventClassifier.js';

const subjects = new Map([
    ['BTT', 'mtb'], ['BTT Enduro', 'enduro'], ['BTT DHI / DHU', 'downhill'],
    ['Estrada', 'road'], ['Granfondo', 'fondo'], ['Estrada CRI / ITT', 'tt'], ['Estrada CRE / TTT', 'tt'],
    ['Pista', 'track'], ['Ciclocrosse', 'cross'], ['Gravel', 'gravel'], ['BMX', 'bmx'],
    ['Passeio / Lazer', 'leisure'], ['Paraciclismo', 'para'], ['E-Sports', 'indoor'],
]);

// Decorative, never used as evidence about a course, venue or participant.
// A stable selection avoids downloading both versions or flickering on hydration.
export function raceCover(event) {
    const discipline = getEventDiscipline(event);
    const subject = subjects.get(discipline) || subjects.get(getRaceTypeFamily(discipline));
    if (!subject) return null;
    let hash = 0;
    for (const char of String(event.id || event.title || '')) {
        hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
    }
    const variant = 1 + (hash % 2);
    if (subject === 'road' && variant === 1) return '/cycling-login.webp';
    return '/covers/' + subject + '-' + variant + '.webp';
}
