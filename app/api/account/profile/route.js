import {initialAccount} from '../../../lib/initialAccount.js';
import {getPublicCalendarEvents} from '../../../lib/getPublicCalendarEvents.js';
import {prisma} from '../../../lib/db.js';
import {auth} from '../../../lib/sessionServer.js';
import {login} from '../../../lib/login.js';
import {DAY} from '../../../lib/authConfig.js';
import {copyCookies} from '../../../lib/loginRequests.js';
import {getUserRole} from '../../../lib/auth-helpers.js';
import {accountView,publicProfile} from '../../../lib/accountDirectory.js';
import {privateJson,sameOriginJson} from '../../../lib/requestBody.js';

export const dynamic='force-dynamic';
export async function GET(request) {
    const {userId,sessionId}=await auth();
    if(!userId){
        const response=privateJson({user:null});
        response.headers.append('set-cookie','cycling_active=; Path=/; Max-Age=0; SameSite=Lax');
        return response;
    }
    const now=new Date();
    const row=await prisma.ccUser.findUnique({where:{id:userId},include:{
        accounts:{where:{providerId:'google',calendarGranted:true,accessToken:{not:null},
            OR:[{accessTokenExpiresAt:null},{accessTokenExpiresAt:{gt:now}},
                {refreshToken:{not:null},OR:[{refreshTokenExpiresAt:null},{refreshTokenExpiresAt:{gt:now}}]}]},
            select:{calendarGranted:true}},
        profile:true,sessions:{where:{id:sessionId},select:{createdAt:true,expiresAt:true,updatedAt:true}}
    }});
    const session=row?.sessions[0];
    if(!session)return privateJson({user:null});
    const user={...publicProfile(row),role:getUserRole(accountView(row))};
    const mode=new URL(request.url).searchParams.get('start');
    const initial=await initialAccount(prisma,user,mode,getPublicCalendarEvents);
    const response=privateJson({user,initial});
    // The browser receives the refreshed HttpOnly cookie on the profile call.
    // Read-only API calls must never consume the refresh without sending it.
    if(session.expiresAt-session.createdAt>DAY*1000 && Date.now()-session.updatedAt>=DAY*1000) {
        const renewed=await login().api.getSession({headers:request.headers,returnHeaders:true});
        if(renewed.response?.session.id!==sessionId)return privateJson({user:null});
        copyCookies(renewed,response,false);
    }
    return response;
}
export async function POST(request) {
    const {userId}=await auth();
    if(!userId)return privateJson({},401);
    let body;
    try{body=await sameOriginJson(request,250000);}catch{return privateJson({},400);}
    if(body?.userId!==userId)return privateJson({},403);
    const {favorites,favoriteEditionExclusions}=body;
    if(![favorites,favoriteEditionExclusions].every(a=>Array.isArray(a)&&a.length<=3000&&
        a.every(id=>typeof id==='string'&&id.length>0&&id.length<=1000)))return privateJson({},400);
    const data={favorites:{favorites,favoriteEditionExclusions}};
    await prisma.ccProfile.upsert({where:{userId},create:{userId,...data},update:data});
    return privateJson({success:true});
}
