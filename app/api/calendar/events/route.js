import { calendarEntry } from '@/app/utils/calendarEntries';
import { auth, directory } from '@/app/lib/sessionServer';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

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
        }
    } catch (e) {
        console.warn("Aviso ao procurar calendário Cycling Calendar:", e);
    }
    return 'primary';
}

export async function GET(req) {
    try {
        const {userId}=await auth();

        if (!userId) {
            return NextResponse.json({ 
                success: true, 
                signedIn: false, 
                markedEventIds: [], 
                markedDates: {} 
            });
        }

        let token;
        try {
            const client = await directory();
            const response = await client.users.getUserOauthAccessToken(userId);
            const tokens = response?.data || response;
            if (Array.isArray(tokens) && tokens.length > 0) {
                token = tokens[0].token;
            }
        } catch (e) {
            const reconnect=e?.body?.code==='FAILED_TO_GET_ACCESS_TOKEN';
            return NextResponse.json({success:false,error:reconnect?'GOOGLE_CALENDAR_RECONNECT':'GOOGLE_CALENDAR_UNAVAILABLE'},{status:503});
        }

        if (!token) {
            return NextResponse.json({ 
                success: true, 
                signedIn: false, 
                markedEventIds: [], 
                markedDates: {} 
            });
        }

        const targetCalendarId = await getTargetCalendarId(token);

        // Fetch events from Google Calendar
        const calUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(targetCalendarId)}/events?maxResults=2500&singleEvents=true`;
        const calRes = await fetch(calUrl, {
            headers: { 'Authorization': `Bearer ${token}` }
        });

        if (!calRes.ok) {
            const denied=calRes.status===403 && (await calRes.json().catch(()=>null))?.error?.errors?.some(
                item=>item.reason==='insufficientPermissions');
            if(calRes.status===401 || denied)
                return NextResponse.json({success:false,error:'GOOGLE_CALENDAR_RECONNECT'},{status:403});
            return NextResponse.json({ success: false, error: 'GOOGLE_CALENDAR_UNAVAILABLE' }, { status: 503 });
        }

        const calData = await calRes.json();
        const items = calData.items || [];

        const markedEntries = {};
        const markedEventIds = [];
        const markedDates = {};

        for (const item of items) {
            const cyclingId = item.extendedProperties?.private?.cyclingCalendarEventId;
            if (!cyclingId || item.status === "cancelled") continue;
            const entry = calendarEntry(item);
            if (entry) markedEntries[cyclingId] = entry;

            markedEventIds.push(cyclingId);

            const isRegOpen = /[_-]reg_open$/.test(cyclingId);
            const isRegClose = /[_-]reg_close$/.test(cyclingId);
            const isMainRace = !isRegOpen && !isRegClose;

            if (isMainRace) {
                // Obter a data no formato YYYY-MM-DD
                const startDateStr = item.start?.date || (item.start?.dateTime ? item.start.dateTime.split('T')[0] : null);
                if (startDateStr) {
                    // Keep calendars created by previous versions readable without
                    // adding decorative symbols to new entries.
                    const cleanTitle = (item.summary || '').replace(/^\u{1F6B4}(?:\u200D\u2642\uFE0F)?\s*/u, '').trim();
                    markedDates[startDateStr] = {
                        eventId: cyclingId,
                        title: cleanTitle || 'Prova Agendada',
                        googleEventId: item.id
                    };
                }
            }
        }

        return NextResponse.json({
            success: true,
            signedIn: true,
            calendar: targetCalendarId,
            markedEventIds,
            markedEntries,
            markedDates
        });

    } catch (error) {
        console.error("Error reading calendar events:", error);
        return NextResponse.json({ 
            success: false, 
            error: error.message || 'Erro ao obter eventos do calendário' 
        }, { status: 500 });
    }
}
