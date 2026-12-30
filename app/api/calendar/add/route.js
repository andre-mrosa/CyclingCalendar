import { auth, directory } from '@/app/lib/sessionServer';
import { NextResponse } from 'next/server';
import { detectRaceDate } from '@/app/utils/detectRaceDate';
import { eventDestination } from '@/app/utils/eventDestination';
import { calendarEntry } from '@/app/utils/calendarEntries';
import {monthlyRegistration,expectedOpeningLabel,monthlyOpeningNote} from '@/app/utils/partialDates';
import {registrationReminders,calendarIdentifiers,registrationCalendarDate} from '@/app/utils/registrationReminders';

async function getTargetCalendarId(token) {
    try {
        const listRes = await fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList', {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        if (listRes.ok) {
            const listData = await listRes.json();
            const existing = listData.items?.find(c => /^cycling\s*calendar$/i.test(c.summary));
            if (existing) {
                return existing.id;
            }

            const createRes = await fetch('https://www.googleapis.com/calendar/v3/calendars', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    summary: 'Cycling Calendar',
                    description: 'Provas e eventos de ciclismo sincronizados pelo CyclingCalendar.pt',
                    timeZone: 'Europe/Lisbon'
                })
            });

            if (createRes.ok) {
                const newCal = await createRes.json();
                return newCal.id;
            }
        }
    } catch (e) {
        console.warn("Cannot create/fetch secondary calendar, fallback to primary:", e);
    }
    
    return null;
}

export async function POST(req) {
    try {
        const authCtx = auth();
        const { userId } = authCtx.userId ? authCtx : await authCtx;

        if (!userId) {
            return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
        }

        const body = await req.json();
        const { event, type = 'race' } = body;

        if (!event || !event.id) {
            return NextResponse.json({ error: 'Dados do evento em falta' }, { status: 400 });
        }

        if (!['race', 'reg_open', 'reg_close'].includes(type)) {
            return NextResponse.json({ error: 'Tipo de evento inválido' }, { status: 400 });
        }
        const raceDates = type === 'race' ? detectRaceDate(event) : null;
        const registrationDate = type === 'reg_open' ? event.registrationOpensAt : event.registrationClosesAt;
        if ((type === 'race' && !raceDates) || (type !== 'race' && (!registrationDate || !Number.isFinite(new Date(registrationDate).getTime())))) {
            return NextResponse.json({ error: 'Data por confirmar na fonte' }, { status: 400 });
        }

        let token;
        try {
            const client = typeof directory === 'function' ? await directory() : directory;
            const response = await client.users.getUserOauthAccessToken(userId, 'oauth_google');
            const tokens = response.data || response; 
            if (Array.isArray(tokens) && tokens.length > 0) {
                token = tokens[0].token;
            }
        } catch (e) {
            console.error("Error fetching token:", e);
        }

        if (!token) {
            return NextResponse.json({ error: 'No OAuth token' }, { status: 403 });
        }

        const targetCalendarId = await getTargetCalendarId(token);
        if (!targetCalendarId) return NextResponse.json({error:'Não foi possível aceder ao calendário Cycling Calendar.'},{status:503});
        const eventKey = type === 'race' ? event.id : `${event.id}-${type}`;
        
        const checkUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(targetCalendarId)}/events?privateExtendedProperty=${encodeURIComponent('cyclingCalendarEventId=' + eventKey)}`;
        const checkRes = await fetch(checkUrl, { headers: { 'Authorization': `Bearer ${token}` } });
        if (!checkRes.ok) return NextResponse.json({error:'Não foi possível verificar se a prova já está na agenda.'},{status:503});

        let replaceReminderId=null;
        if (checkRes.ok) {
            const checkData = await checkRes.json();
            if (type === 'race') {
                // A saved calendar entry may use a different ID from the
                // edition now displayed after two sources were combined.
                const ids = calendarIdentifiers(String(event.id),'event',Array.isArray(event._allIds) ? event._allIds : []);
                if (ids.length > 50 || ids.some(id => id.length > 1000)) return NextResponse.json({error:'Invalid event identifiers'},{status:400});
                for (const id of ids) {
                    let matches = checkData;
                    if (id !== eventKey) {
                        const url = new URL(checkUrl);
                        url.searchParams.set('privateExtendedProperty','cyclingCalendarEventId=' + id);
                        const response = await fetch(url.href,{headers:{Authorization:'Bearer ' + token}});
                        if (!response.ok) return NextResponse.json({error:'Calendar check failed'},{status:503});
                        matches = await response.json();
                    }
                    const match = matches.items?.find(item => item.status !== 'cancelled');
                    if (match) return NextResponse.json({success:true,message:'exists',calendar:targetCalendarId,
                        id,googleEventId:match.id,entry:calendarEntry(match)});
                }
            }
            if(type!=='race') {
                for(const key of calendarIdentifiers(String(event.id),type==='reg_open'?'registration_open':'registration_close',event._allIds||[]).filter(key=>key!==eventKey).slice(0,99)) {
                    const response=await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(targetCalendarId)}/events?privateExtendedProperty=${encodeURIComponent('cyclingCalendarEventId='+key)}`,{headers:{Authorization:`Bearer ${token}`}});
                    if(!response.ok)return NextResponse.json({error:'Não foi possível verificar o lembrete existente.'},{status:503});
                    const data=await response.json();checkData.items=[...(checkData.items||[]),...(data.items||[])];
                }
            }
            if (type !== 'race' && checkData.items && checkData.items.length > 0) {
                const expected=registrationCalendarDate(event,type)?.toISOString()||'';
                const reminder=checkData.items.find(item=>item.extendedProperties?.private?.registrationPrecision==='month'||(item.start&&(item.start.dateTime?item.start.dateTime.slice(0,19)!==expected.slice(0,19):item.start.date!==expected.slice(0,10)||!monthlyRegistration(event))));
                if(reminder?.id&&!(type==='reg_open'&&monthlyRegistration(event)))replaceReminderId=reminder.id;
                else {
                    for(const id of [...new Set(checkData.items.map(item=>item.id).filter(Boolean))]) {
                        const response=await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(targetCalendarId)}/events/${encodeURIComponent(id)}`,{method:'PATCH',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({reminders:registrationReminders()})});
                        if(!response.ok)return NextResponse.json({error:'Não foi possível atualizar os avisos.'},{status:503});
                    }
                    return NextResponse.json({success:true,message:'exists'});
                }
            }
        }

        let gEvent = {
            extendedProperties: { private: { cyclingCalendarEventId: eventKey.toString() } },
            reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 2880 }, { method: 'popup', minutes: 10080 }] }
        };

        if (type === 'race') {
            const startDateStr = raceDates.raceDateISO;
            const endDt = new Date(raceDates.raceEndDateISO + 'T00:00:00Z');
            endDt.setUTCDate(endDt.getUTCDate() + 1);

            gEvent.summary = event.title;
            gEvent.description = `Mais informações: ${eventDestination(event)}\n\nModalidade: ${event.tag || '-'}\nÂmbito: ${event.ambito || '-'}`;
            gEvent.location = (event.distrito && event.distrito !== 'A definir') ? event.distrito + ', Portugal' : 'Portugal';
            gEvent.start = { date: startDateStr };
            gEvent.end = { date: endDt.toISOString().split('T')[0] };
        } else if (type === 'reg_open' && event.registrationOpensAt) {
            gEvent.description='Mais informações: '+eventDestination(event);
            gEvent.extendedProperties.private.registrationPrecision=monthlyRegistration(event)?'month':'day';
            gEvent.summary = (monthlyRegistration(event)?expectedOpeningLabel('pt'):'Abertura Inscrições')+': '+event.title;
            const opening=registrationCalendarDate(event,type);
            gEvent.start = { dateTime: opening.toISOString().slice(0,19), timeZone:'Europe/Lisbon' };
            gEvent.end = { dateTime: new Date(opening.getTime() + 3600000).toISOString().slice(0,19), timeZone:'Europe/Lisbon' };
            gEvent.reminders=registrationReminders();
            if(monthlyRegistration(event)) {
                gEvent.description=monthlyOpeningNote+'\n'+eventDestination(event);
                gEvent.extendedProperties.private.registrationPrecision='month';
                gEvent.reminders=registrationReminders();
            }
        } else if (type === 'reg_close' && event.registrationClosesAt) {
            gEvent.summary = 'Fim Inscrições: ' + event.title;
            const closing=registrationCalendarDate(event,type);
            gEvent.start = { dateTime: closing.toISOString().slice(0,19), timeZone:'Europe/Lisbon' };
            gEvent.end = { dateTime: new Date(closing.getTime() + 3600000).toISOString().slice(0,19), timeZone:'Europe/Lisbon' };
            gEvent.reminders=registrationReminders();
        } else {
            return NextResponse.json({ error: 'Missing dates for this type' }, { status: 400 });
        }

        if(replaceReminderId&&type!=='race'){gEvent.start.date=null;gEvent.end.date=null;}
        const createRes = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(targetCalendarId)}/events${replaceReminderId?'/'+encodeURIComponent(replaceReminderId):''}`, {
            method: replaceReminderId?'PATCH':'POST',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(gEvent)
        });

        if (!createRes.ok) return NextResponse.json({ error: 'Create failed' }, { status: 500 });
        if (type === 'race') {
            const created = await createRes.json().catch(() => null);
            return NextResponse.json({success:true,message:'created',calendar:targetCalendarId,id:eventKey,
                googleEventId:created?.id,entry:calendarEntry(created?.start ? created : gEvent)});
        }
        return NextResponse.json({ success: true, message: 'created', calendar: targetCalendarId });

    } catch (error) {
        console.error("Calendar API Error:", error);
        return NextResponse.json({ error: 'Internal Error' }, { status: 500 });
    }
}
