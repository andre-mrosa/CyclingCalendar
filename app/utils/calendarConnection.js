import {fetchJsonDeadline} from './fetchJsonDeadline.js';

export const calendarKey = userId => userId ? ['/api/calendar/events',userId] : null;

export async function fetchCalendar([url]) {
    const {response,data}=await fetchJsonDeadline(url);
    if (!response.ok || !data.success) {
        const error=new Error('Calendar unavailable');
        error.reconnect=data?.error==='GOOGLE_CALENDAR_RECONNECT';
        throw error;
    }
    return data;
}

// The latest Calendar response can detect a revoked grant before the next
// profile refresh. Network failures alone are not evidence of revocation.
export function calendarConnection(profile,calendar,error) {
    if(!profile) return null;
    if(!profile.calendarConnected) return 'calendar';
    if(error) return error.reconnect?'reconnect':'checkCalendar';
    return calendar?.signedIn===false?'reconnect':'connected';
}
