'use client';
import {useState} from 'react';
import {Bike, Mail} from 'lucide-react';
import {useClientReady} from '../hooks/useBrowserState';
import {useTranslation} from '../i18n/useTranslation';
import {loginText} from '../i18n/loginCopy';
import {returnPath} from '../lib/loginReturn';
import {accountRequest} from './SessionProvider';

export default function AuthForm(){
    const ready=useClientReady();
    return ready?<Login/>:null;
}
function Login(){
    const {language,t}=useTranslation(),tr=key=>loginText(language,key);
    const params=new URLSearchParams(location.search);
    const [email,setEmail]=useState(''),[code,setCode]=useState(''),[sent,setSent]=useState(false);
    const [busy,setBusy]=useState(false),[error,setError]=useState(params.has('error')?'googleError':'');
    const [remember,setRemember]=useState(true),[calendar,setCalendar]=useState(params.has('calendar'));
    const path=returnPath(params.get('next')||params.get('redirect_url'),location.origin);
    async function submit(google){
        if(busy)return;
        setBusy(true);setError('');
        try{
            if(google){
                const result=await accountRequest('/api/auth/sign-in/social',{path,remember,calendar});
                location.assign(result.url);
            }else if(!sent){
                await accountRequest('/api/auth/email-otp/send-verification-otp',{email});
                setSent(true);setBusy(false);
            }else{
                await accountRequest('/api/auth/sign-in/email-otp',{email,otp:code,remember});
                location.replace(path);
            }
        }catch(e){setError(e.status===429?'limited':'failure');setBusy(false);}
    }
    const btn='w-full rounded-xl flex items-center gap-2 justify-center px-4 py-3 font-semibold disabled:opacity-50';
    return <form className="max-w-[26rem] w-full p-6 sm:p-8 rounded-2xl border border-current/15 bg-soft text-ink text-sm space-y-4"
        onSubmit={e=>{e.preventDefault();submit(false);}}>
        <div className="flex items-center gap-3"><Bike size={30} className="text-brand"/><h1 className="font-bold text-2xl">{t('nav_signin')}</h1></div>
        {params.has('fresh')&&<p>{tr('fresh')}</p>}
        <label className="flex gap-2 items-center"><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/>{tr('remember')}</label>
        {!sent&&<>
            <button type="button" className={btn+' bg-brand text-canvas'} disabled={busy} onClick={()=>submit(true)}>{tr('google')}</button>
            <label className="flex items-center gap-2"><input type="checkbox" checked={calendar} onChange={e=>setCalendar(e.target.checked)}/>{tr('calendar')}</label>
            <div className="flex items-center gap-3 text-muted"><hr className="flex-1 border-current/20"/>{tr('or')}<hr className="flex-1 border-current/20"/></div>
            <label className="block">Email<input className="block mt-2 w-full bg-canvas border border-current/25 p-3 rounded-xl text-base" value={email} type="email" autoComplete="email" required onChange={e=>setEmail(e.target.value)}/></label>
        </>}
        {sent&&<label className="block">{tr('enter')}<input className="block mt-3 w-full bg-canvas border border-current/25 p-3 rounded-xl text-center text-xl tracking-widest" value={code} required autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} onChange={e=>setCode(e.target.value)}/></label>}
        <button className={btn+' border border-current/30'} disabled={busy} type="submit"><Mail size={17}/>{sent?t('nav_signin'):tr('send')}</button>
        {sent?<button type="button" className="underline" onClick={()=>{setSent(false);setCode('');setError('');}}>{tr('change')}</button>:<p className="text-muted text-xs">{tr('help')}</p>}
        {error&&<p role="alert" className="text-red-600 dark:text-red-300">{tr(error)}</p>}
    </form>;
}
