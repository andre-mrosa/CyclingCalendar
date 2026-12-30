import {symmetricEncrypt,symmetricDecrypt} from 'better-auth/crypto';
import {calendarEntry} from '../utils/calendarEntries.js';

const root='https://www.googleapis.com/calendar/v3';
const day=86400000;
export const cursorLimit=96000;
const key=()=>process.env.BETTER_AUTH_SECRET && 'calendar-v1:'+process.env.BETTER_AUTH_SECRET;
async function restore(cursor,owner){
    if(!cursor||cursor.length>cursorLimit||!key())return null;
    try{
        const saved=JSON.parse(await symmetricDecrypt({key:key(),data:cursor}));
        if(saved.owner===owner&&saved.expires>Date.now()&&saved.token)return saved;
    }catch{/* Old or unavailable state requires a fresh read. */}
    return null;
}
async function request(url,access){
    const res=await fetch(url,{headers:{Authorization:'Bearer '+access},cache:'no-store',signal:AbortSignal.timeout(12000)});
    if(res.ok)return res.json();
    const denied=res.status===403&&(await res.json().catch(()=>null))?.error?.errors?.some(e=>e.reason==='insufficientPermissions');
    throw Object.assign(Error('Calendar read failed'),{status:res.status,reconnect:denied||res.status===401});
}
async function findCalendar(access){
    let page;
    do{
        const data=await request(root+'/users/me/calendarList'+(page?'?pageToken='+encodeURIComponent(page):''),access);
        const match=data.items?.find(c=>/^cycling\s*calendar$/i.test(c.summary));
        if(match)return match.id;
        page=data.nextPageToken;
    }while(page);
    return 'primary';
}

async function list(access,calendar,previous){
    const rows=new Map(previous?.rows);
    const params=new URLSearchParams({maxResults:'2500',singleEvents:'true',
        fields:'nextSyncToken,nextPageToken,items(id,status,summary,start,end,reminders,extendedProperties/private)'});
    if(previous)params.set('syncToken',previous.token);
    for(;;){
        const result=await request(root+'/calendars/'+encodeURIComponent(calendar)+'/events?'+params,access);
        for(const item of result.items||[]){
            // Deleted entries may contain only their Google ID.
            rows.delete(item.id);
            const id=item.extendedProperties?.private?.cyclingCalendarEventId;
            if(item.id&&id&&item.status!=='cancelled')rows.set(item.id,{id,entry:calendarEntry(item)});
        }
        if(!result.nextPageToken)return {rows:[...rows],token:result.nextSyncToken};
        params.set('pageToken',result.nextPageToken);
    }
}
export async function readGoogleCalendar(access,owner,cursor){
    const previous=await restore(cursor,owner);
    const reuse=previous&&previous.calendar!=='primary'&&Date.now()-previous.listedAt<3600000;
    const calendar=reuse?previous.calendar:await findCalendar(access);
    let result;
    try{result=await list(access,calendar,previous?.calendar===calendar?previous:null);}
    catch(error){
        if(previous&&[404,410].includes(error.status))return readGoogleCalendar(access,owner,null);
        throw error;
    }
    const markedEntries=Object.create(null),markedDates=Object.create(null),markedEventIds=[];
    for(const [googleEventId,{id,entry}] of result.rows){
        markedEventIds.push(id);
        if(!entry)continue;
        markedEntries[id]=entry;
        if(!/[_-]reg_(open|close)$/.test(id)&&entry.start){
            markedDates[entry.start.slice(0,10)]={eventId:id,googleEventId,
                title:entry.title.replace(/^\u{1F6B4}(?:\u200D\u2642\uFE0F)?\s*/u,'').trim()||'Prova Agendada'};
        }
    }
    const data={success:true,signedIn:true,calendar,markedEventIds,markedEntries,markedDates};
    if(result.token&&key()){
        // No OAuth credential or unrelated Google event ever leaves the server.
        const payload={...result,owner,calendar,listedAt:reuse?previous.listedAt:Date.now(),expires:previous?.expires||Date.now()+day};
        const sealed=await symmetricEncrypt({key:key(),data:JSON.stringify(payload)});
        if(sealed.length<=cursorLimit)data.cursor=sealed;
    }
    return data;
}
