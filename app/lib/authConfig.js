import { randomBytes } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { emailOTP } from 'better-auth/plugins/email-otp';
import { Resend } from 'resend';

export const DAY = 86400;
export const calendarScopes = ['calendar.events','calendar.calendarlist.readonly','calendar.app.created']
    .map(scope=>'https://www.googleapis.com/auth/'+scope);

export function siteOrigin(env) {
    return env.VERCEL_ENV==='production' ? 'https://www.cyclingcalendar.pt' :
        new URL(env.BETTER_AUTH_URL || 'http://localhost:3000').origin;
}
export function createLogin(database, env, {temporary=false, consent=false, sendCode}={}) {
    const baseURL=siteOrigin(env);
    if(!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length<32 ||
        !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) throw Error('Login configuration missing');
    return betterAuth({
        baseURL, trustedOrigins:[baseURL], secret:env.BETTER_AUTH_SECRET, database,
        appName:'CyclingCalendar', telemetry:{enabled:false},
        user:{modelName:'CcUser'}, verification:{modelName:'CcVerification'},
        account:{modelName:'CcAccount', encryptOAuthTokens:true, accountLinking:{disableImplicitLinking:true},
            additionalFields:{calendarGranted:{type:'boolean',required:false,defaultValue:false,returned:false}}},
        session:{modelName:'CcSession',expiresIn:temporary?DAY:365*DAY,updateAge:DAY,
            disableSessionRefresh:temporary,cookieCache:{enabled:false}},
        rateLimit:{enabled:true,storage:'database',modelName:'CcRateLimit',window:60,max:60},
        advanced:{
            cookiePrefix:'cycling', useSecureCookies:baseURL.startsWith('https:'),
            database:{generateId:({model})=>(model==='user'||model==='CcUser'?'user_':'')+randomBytes(18).toString('hex')},
            ipAddress:{ipAddressHeaders:['x-vercel-forwarded-for','x-forwarded-for']},
        },
        socialProviders:{google:{
            clientId:env.GOOGLE_CLIENT_ID,clientSecret:env.GOOGLE_CLIENT_SECRET,
            accessType:'offline', includeGrantedScopes:true, prompt:consent?'consent':'select_account',
            // Better Auth leaves the initial scope string unchanged at subsequent
            // sign-ins. Use grants from Google's token exchange, never request input.
            getAccountFields:tokens=>({calendarGranted:calendarScopes.every(scope=>tokens.scopes?.includes(scope))}),
        }},
        plugins:[emailOTP({
            expiresIn:600,otpLength:6,allowedAttempts:5,storeOTP:'hashed',
            async sendVerificationOTP({email,otp,type}) {
                if(type!=='sign-in')throw Error('Unsupported request');
                if(sendCode)return sendCode({email,otp});
                const from=env.EDITION_ALERTS_FROM_EMAIL;
                if(!env.RESEND_API_KEY || !from)throw Error('Email configuration missing');
                const {error}=await new Resend(env.RESEND_API_KEY).emails.send({
                    from,to:email,subject:'CyclingCalendar · Código de acesso / Sign-in code',
                    text:'O teu código de acesso é '+otp+'. Expira em 10 minutos. Se não o pediste, ignora este email.\n\nYour sign-in code is '+otp+'. It expires in 10 minutes. Ignore this email if you did not request it.',
                });
                if(error)throw Error('Delivery failed');
            },
        })],
    });
}
