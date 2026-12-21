import {calendarScopes, siteOrigin} from './authConfig.js';
import {privateJson, sameOriginJson} from './requestBody.js';

import {returnPath} from './loginReturn.js';
const modeName='cycling_login_mode';
export function copyCookies(source,target,temporary) {
    for(let cookie of source.headers.getSetCookie()){
        if (/^(?:__Secure-)?cycling\.session_token=/.test(cookie)) {
            const clear=/session_token=;|max-age=0/i.test(cookie);
            if (temporary && !clear) cookie=cookie.replace(/; (?:max-age|expires)=[^;]*/ig,'');
            // A non-identifying presence hint avoids a profile request for guests.
            // Never use the hint to authorize a request.
            const hint=cookie.replace(/^[^;]*/,'cycling_active='+(clear?'':'1')).replace(/; HttpOnly/i,'');
            target.headers.append('set-cookie',hint);
        }
        target.headers.append('set-cookie',cookie);
    }
    return target;
}

// Only forward known actions. Keep provider tokens, session tokens, user
// updates and arbitrary scopes out of the browser-facing API.
export async function handleLogin(request, instance, env) {
    const url=new URL(request.url);
    const origin=siteOrigin(env);
    const action=url.pathname.slice('/api/auth/'.length);
    if(request.method==='GET' && action==='callback/google') {
        const temporary=!(request.headers.get('cookie')||'').split(/;\s*/).includes(modeName+'=long');
        const result=await instance(temporary).handler(request);
        const headers=new Headers(result.headers);
        headers.delete('set-cookie');
        if(headers.get('location')?.startsWith(origin+'/api/auth/error'))headers.set('location',origin+'/sign-in?error=google');
        headers.set('Cache-Control','private, no-store');
        return copyCookies(result,new Response(result.body,{status:result.status,headers}),temporary);
    }
    if(request.method!=='POST' || !['link-social','sign-in/social','sign-in/email-otp','email-otp/send-verification-otp','sign-out'].includes(action)) {
        return privateJson({},404);
    }
    if (request.headers.get('origin')!==origin) return privateJson({},403);
    let input;
    try{input=await sameOriginJson(request,6000);}catch{return privateJson({},400);}
    if(!input || typeof input!=='object')return privateJson({},400);
    const linking=action==='link-social';
    const temporary=linking || input.remember!==true;
    const social=linking || action==='sign-in/social';
    const consent=linking || (social && input.calendar===true);
    const email=typeof input.email==='string'?input.email.trim().toLowerCase():'';
    const body=social?{provider:'google',disableRedirect:true,callbackURL:returnPath(input.path,origin),
        errorCallbackURL:'/sign-in?error=google',scopes:consent?calendarScopes:[]}:
        action==='sign-out'?{}:action==='sign-in/email-otp'?{email,otp:input.otp}:{email,type:'sign-in'};
    const headers=new Headers(request.headers);
    headers.delete('content-length');
    headers.delete('content-encoding');
    const result=await instance(temporary,consent).handler(new Request(origin+'/api/auth/'+action,{
        method:'POST',headers,body:JSON.stringify(body)
    }));
    if(!result.ok)return privateJson({success:false},result.status>=400?result.status:400);
    const output=privateJson(social?{url:(await result.json()).url}:{success:true});
    if(social)output.headers.append('set-cookie',modeName+'='+(temporary?'short':'long')+
        '; Path=/api/auth/callback/google; Max-Age=600; HttpOnly; SameSite=Lax'+(origin.startsWith('https:')?'; Secure':''));
    return copyCookies(result,output,temporary);
}
