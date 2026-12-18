import { originalEventUrl } from '../lib/publicEvent.js';
import { detectRaceDate } from './detectRaceDate.js';
import {monthlyRegistration,expectedOpeningLabel,monthlyOpeningNote} from './partialDates.js';
import {registrationAlarmLines,registrationCalendarDate} from './registrationReminders.js';

/**
 * Utilitários para exportar eventos para Google Calendar, Apple Calendar e ficheiro iCal (.ics)
 */

function formatIcsDate(dateObj) {
    if (!dateObj || isNaN(dateObj.getTime())) return '';
    return dateObj.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

export function getCalendarDates(event) {
    if (!event) return null;
    const race = detectRaceDate(event);
    if (!race) return null;
    const startISO = race.raceDateISO;
    const endISO = race.raceEndDateISO;
    const start = new Date(`${startISO}T00:00:00Z`);
    const end = new Date(`${endISO}T00:00:00Z`);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end < start ||
        start.toISOString().slice(0, 10) !== startISO || end.toISOString().slice(0, 10) !== endISO) return null;
    end.setUTCDate(end.getUTCDate() + 1);
    return { start: startISO.replaceAll('-', ''), end: end.toISOString().slice(0, 10).replaceAll('-', '') };
}

export function getGoogleCalendarDatePayload(event) {
    const dates = getCalendarDates(event);
    if (!dates) return null;
    const iso = value => `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
    return { start: { date: iso(dates.start) }, end: { date: iso(dates.end) } };
}

export function buildEventsIcsContent(events, origin) {
    const entries = (events || []).map(event => buildIcsContent(event, origin))
        .filter(Boolean).map(content => content.slice(content.indexOf('BEGIN:VEVENT'), content.lastIndexOf('END:VCALENDAR')));
    if (!entries.length) return null;
    return 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Cycling Calendar Portugal//PT\r\nCALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\n' + entries.join('') + 'END:VCALENDAR\r\n';
}

function escapeText(value) {
    return String(value || '').replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,');
}

function foldLine(line) {
    let result = '', length = 0;
    for (const character of line) {
        const bytes = new TextEncoder().encode(character).length;
        if (length + bytes > 75) { result += '\r\n '; length = 1; }
        result += character;
        length += bytes;
    }
    return result;
}

export function generateGoogleCalendarUrl(event, type = 'race') {
    if (!event) return null;
    let title = event.title || 'Prova de Ciclismo';
    let dates = getCalendarDates(event);
    if (type === 'reg_open' && event.registrationOpensAt) {
        title = (monthlyRegistration(event)?expectedOpeningLabel('pt'):'Abertura Inscrições')+': '+title;
        const d = registrationCalendarDate(event,'reg_open');
        if(!d)return null;
        const end = new Date(d.getTime() + 60*60*1000);
        dates = { start: formatIcsDate(d).replace(/Z$/, ''), end: formatIcsDate(end).replace(/Z$/, '') };
    } else if (type === 'reg_close' && event.registrationClosesAt) {
        title = 'Fim Inscrições: ' + title;
        const d = registrationCalendarDate(event,'reg_close');
        if(!d)return null;
        const end = new Date(d.getTime() + 60*60*1000);
        dates = { start: formatIcsDate(d).replace(/Z$/, ''), end: formatIcsDate(end).replace(/Z$/, '') };
    }
    if (!dates) return null;

    const encTitle = encodeURIComponent(title);
    const encLocation = encodeURIComponent(event.distrito || '');
    const encDetails = encodeURIComponent(
        'Prova: ' + (event.title || '') + '\nModalidade: ' + (event.tag || 'Ciclismo') + '\nMais detalhes e inscrições: ' + (originalEventUrl(event.link) || '')+(type==='reg_open'&&monthlyRegistration(event)?'\n'+monthlyOpeningNote:'')
    );

    const datesParam = '&dates=' + dates.start + '/' + dates.end;
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encTitle + '&location=' + encLocation + '&details=' + encDetails + datesParam + '&ctz=Europe%2FLisbon';
}

export function buildIcsContent(event, origin = 'https://cyclingcalendar.pt') {
    if(!event)return null;
    const dates = getCalendarDates(event);
    if (!dates && ![event.registrationOpensAt,event.registrationClosesAt].some(value=>value&&Number.isFinite(new Date(value).getTime()))) return null;
    const nowStr = formatIcsDate(new Date());

    const eventUrl = originalEventUrl(event.link) || '';
    const cleanTitle = escapeText(event.title || 'Prova de Ciclismo');
    const cleanLocation = escapeText(event.distrito || '');
    const cleanDescription = escapeText(`Prova: ${event.title || 'Prova de Ciclismo'}\nModalidade: ${event.tag || 'Ciclismo'}\nConsulta o programa oficial para confirmar os horários.\nDetalhes e inscrições: ${eventUrl}`);

    const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Cycling Calendar Portugal//PT',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        ...(dates?['BEGIN:VEVENT',
        `UID:event-${encodeURIComponent(event.id)}@cyclingcalendar.pt`,
        `DTSTAMP:${nowStr}`,
        `DTSTART;VALUE=DATE:${dates.start}`,
        `DTEND;VALUE=DATE:${dates.end}`,
        `SUMMARY:${cleanTitle}`,
        `DESCRIPTION:${cleanDescription}`,
        `LOCATION:${cleanLocation}`,
        `URL:${eventUrl}`,
        'STATUS:CONFIRMED',
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        'TRIGGER:-P1D',
        'DESCRIPTION:Lembrete de prova de ciclismo',
        'END:VALARM',
        'END:VEVENT']:[])
    ];

    if (event.registrationOpensAt) {
        const d = registrationCalendarDate(event,'reg_open');
        if (d&&Number.isFinite(d.getTime())) {
            lines.push(
                'BEGIN:VEVENT',
                `UID:reg-open-${encodeURIComponent(event.id)}@cyclingcalendar.pt`,
                `DTSTAMP:${nowStr}`,
                `DTSTART;TZID=Europe/Lisbon:${formatIcsDate(d).replace(/Z$/, '')}`,`DTEND;TZID=Europe/Lisbon:${formatIcsDate(new Date(d.getTime() + 60*60*1000)).replace(/Z$/, '')}`,
                `SUMMARY:${monthlyRegistration(event)?expectedOpeningLabel('pt'):'Abertura Inscrições'}: ${cleanTitle}`,
                `DESCRIPTION:${cleanDescription}${monthlyRegistration(event)?'\\n'+escapeText(monthlyOpeningNote):''}`,
                `URL:${eventUrl}`,
                'STATUS:CONFIRMED',
                ...registrationAlarmLines(monthlyRegistration(event)?'Confirmar abertura prevista de inscrições':'Abertura de inscrições'),
                'END:VEVENT'
            );
        }
    }

    if (event.registrationClosesAt) {
        const d = registrationCalendarDate(event,'reg_close');
        if (d&&Number.isFinite(d.getTime())) {
            lines.push(
                'BEGIN:VEVENT',
                `UID:reg-close-${encodeURIComponent(event.id)}@cyclingcalendar.pt`,
                `DTSTAMP:${nowStr}`,
                `DTSTART;TZID=Europe/Lisbon:${formatIcsDate(d).replace(/Z$/, '')}`,
                `DTEND;TZID=Europe/Lisbon:${formatIcsDate(new Date(d.getTime() + 60*60*1000)).replace(/Z$/, '')}`,
                `SUMMARY:Fim Inscrições: ${cleanTitle}`,
                `DESCRIPTION:${cleanDescription}`,
                `URL:${eventUrl}`,
                'STATUS:CONFIRMED',
                ...registrationAlarmLines('Fecho de inscrições'),
                'END:VEVENT'
            );
        }
    }

    lines.push('END:VCALENDAR');
    return lines.map(foldLine).join('\r\n') + '\r\n';
}

export function downloadIcsFile(event) {
    if (typeof window === 'undefined') return false;
    const icsContent = buildIcsContent(event, window.location.origin);
    if (!icsContent) return false;

    const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${(event.title || 'prova').toLowerCase().replace(/[^a-z0-9]/g, '_')}.ics`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
}



export async function autoAddToGoogleCalendar(event, type = 'race', gcalUrl, confirmWrite) {
    const language = typeof document !== 'undefined' ? document.documentElement.lang.split('-')[0] : 'pt';
    const messages = {
        pt:['Adicionado com sucesso ao teu Cycling Calendar!','Esta prova já está no teu Cycling Calendar.','Confirma a data na fonte antes de exportar.'],
        en:['Added to your Cycling Calendar!','This event is already in your Cycling Calendar.','Confirm the date at the source before exporting.'],
        es:['Añadido a tu Cycling Calendar.','Esta prueba ya está en tu Cycling Calendar.','Confirma la fecha en la fuente antes de exportar.'],
        fr:['Ajouté à votre Cycling Calendar.','Cette épreuve figure déjà dans votre Cycling Calendar.','Confirmez la date à la source avant d’exporter.'],
    }[language] || ['Adicionado ao Cycling Calendar.','Esta prova já está no Cycling Calendar.','Confirma a data na fonte antes de exportar.'];
    if (!gcalUrl) { window.alert(messages[2]); return false; }
    // Keep the app in focus during a direct save. Opening and closing a blank
    // tab triggered a focus revalidation before the new event was visible.
    const popup = confirmWrite ? null : window.open('about:blank', '_blank');
    try {
        const res = await fetch('/api/calendar/add', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ event, type })
        });
        const data = await res.json();
        if (res.ok && data.success) {
            popup?.close();
            if (confirmWrite) {
                await confirmWrite({id:data.id || event.id, entry:data.entry, googleEventId:data.googleEventId, calendar:data.calendar});
            } else {
                window.dispatchEvent(new Event('cycling-calendar-updated'));
                window.alert(data.message === 'exists' ? messages[1] : messages[0]);
            }
            return true;
        }
        if (confirmWrite && res.status !== 401 && res.status !== 403) throw Error('Calendar write not confirmed');
    } catch (e) {
        if (confirmWrite) throw e;
        console.warn('OAuth API failed, falling back to web:', e);
    }
    
    // Fallback para o link web normal (OAuth falhou ou não tem token)
    if (confirmWrite && window.open(gcalUrl, '_blank')) return false;
    if (popup) popup.location.href = gcalUrl;
    else window.location.assign(gcalUrl);
    return false;
}
