import { auth, directory } from '@/app/lib/sessionServer';
import {readGoogleCalendar,cursorLimit} from '../../../lib/googleIncremental.js';
import {privateJson} from '../../../lib/requestBody.js';

export const dynamic='force-dynamic';
const disconnected=()=>privateJson({success:true,signedIn:false,markedEventIds:[],markedDates:{}});
async function read(cursor){
    try{
        const {userId,sessionId}=await auth();
        if(!userId)return disconnected();
        const client=await directory();
        const response=await client.users.getUserOauthAccessToken(userId);
        const token=(response?.data||response)?.[0]?.token;
        if(!token)return disconnected();
        return privateJson(await readGoogleCalendar(token,JSON.stringify([userId,sessionId]),cursor));
    }catch(error){
        const reconnect=error?.reconnect||error?.body?.code==='FAILED_TO_GET_ACCESS_TOKEN';
        return privateJson({success:false,error:reconnect?'GOOGLE_CALENDAR_RECONNECT':'GOOGLE_CALENDAR_UNAVAILABLE'},reconnect?403:503);
    }
}
export async function GET(){return read(null);}
export async function POST(request){
    if(request.headers.get('origin')!==new URL(request.url).origin)return privateJson({},403);
    if(Number(request.headers.get('content-length'))>cursorLimit)return privateJson({},413);
    const cursor=await request.text();
    return read(cursor.length<=cursorLimit?cursor:null);
}
