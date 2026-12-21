'use client';
import {useState} from 'react';
import Link from 'next/link';
import {useTheme} from 'next-themes';
import {ArrowLeft, ArrowRight, Bike, CalendarDays, Check, ChevronDown, Globe2, LoaderCircle, Mail, Moon, Sun} from 'lucide-react';
import {useClientReady} from '../hooks/useBrowserState';
import {useTranslation} from '../i18n/useTranslation';
import {loginText} from '../i18n/loginCopy';
import {returnPath} from '../lib/loginReturn';
import {accountRequest} from './SessionProvider';
import styles from './AuthForm.module.css';

function GoogleMark(){
    return <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5 5 0 0 1-2.2 3.32v2.76h3.56c2.08-1.92 3.28-4.74 3.28-8.09Z"/>
        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.56-2.76c-.98.66-2.23 1.06-3.72 1.06-2.86 0-5.29-1.93-6.16-4.53H2.17v2.84A11 11 0 0 0 12 23Z"/>
        <path fill="#FBBC05" d="M5.84 14.11a6.6 6.6 0 0 1 0-4.22V7.05H2.17a11 11 0 0 0 0 9.9Z"/>
        <path fill="#EA4335" d="M12 5.36c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.55 10.55 0 0 0 12 1a11 11 0 0 0-9.83 6.05l3.67 2.84A6.57 6.57 0 0 1 12 5.36Z"/>
    </svg>;
}

function Cover({tr}){
    return <div className={styles.cover}>
        <Link prefetch={false} href="/" className={styles.brand}><Bike size={35} strokeWidth={1.7}/>Cycling Calendar</Link>
        <div className={styles.caption}>
            <p>{tr('title')}<br/><span>{tr('finish')}</span></p>
            <svg viewBox="0 0 480 54" fill="none" aria-hidden="true">
                <path d="M0 46H480" stroke="white" opacity=".3" strokeDasharray="2 5"/>
                <path d="M5 46L26 42L35 44L54 35L65 38L83 30L101 33L123 20L131 21L160 35L183 37L204 30L219 31L241 17L248 20L271 6L288 17L309 21L338 36L351 36L372 28L397 33L407 30L433 43L446 40L475 46" stroke="currentColor" strokeLinejoin="round" strokeWidth="2"/>
                <circle cx="5" cy="46" r="4" fill="currentColor"/><circle cx="475" cy="46" r="4" fill="currentColor"/>
            </svg>
        </div>
    </div>;
}

export default function AuthForm(){
    const {language,setLanguage,t}=useTranslation(),tr=key=>loginText(language,key);
    const {resolvedTheme,setTheme}=useTheme();
    const ready=useClientReady();
    const dark=ready && resolvedTheme==='dark';
    return <main className={styles.page} lang={language}>
        <Cover tr={tr}/>
        <div className={styles.panel}>
            <div className={styles.tools}>
                <Link prefetch={false} href="/"><ArrowLeft size={17}/>{tr('back')}</Link>
                <label className={styles.locale}><Globe2 size={16}/>{language.toUpperCase()}<ChevronDown size={13}/>
                    <select aria-label={tr('language')} value={language} onChange={e=>setLanguage(e.target.value)}>
                        <option value="pt">Português</option><option value="en">English</option>
                        <option value="es">Español</option><option value="fr">Français</option>
                    </select>
                </label>
                <button type="button" aria-label={tr('theme')} onClick={()=>setTheme(dark?'light':'dark')}>
                    {dark?<Sun size={19}/>:<Moon size={18}/>}
                </button>
            </div>
            {ready?<Login t={t} tr={tr}/>:<div aria-busy="true"/>}
            <footer className={styles.legal}><Link href="/privacy-policy">{t('footer_privacy')}</Link></footer>
        </div>
    </main>;
}

function Login({t,tr}){
    const params=new URLSearchParams(location.search);
    const [email,setEmail]=useState(''),[code,setCode]=useState(''),[sent,setSent]=useState(false);
    const [busy,setBusy]=useState(false),[error,setError]=useState(params.has('error')?'googleError':'');
    const [remember,setRemember]=useState(true),[calendar,setCalendar]=useState(params.has('calendar'));
    const path=returnPath(params.get('next')||params.get('redirect_url'),location.origin);
    async function submit(google){
        if(busy)return;
        setBusy(google?'google':'email');setError('');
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
    const spinner=<LoaderCircle className="animate-spin" size={19} aria-hidden="true"/>;
    return <form className={styles.form} aria-busy={!!busy} onSubmit={e=>{e.preventDefault();submit(false);}}>
        <h1>{sent?tr('verify'):t('nav_signin')}</h1>
        <p className={styles.intro} aria-live="polite">
            {sent?<>{tr('sentTo')} <strong>{email}</strong>.</>:tr(params.has('fresh')?'fresh':'intro')}
        </p>
        {!sent&&<>
            <button type="button" className={styles.google} disabled={!!busy} onClick={()=>submit(true)}>
                {busy==='google'?spinner:<GoogleMark/>}{tr('google')}
            </button>
            <label className={styles.connect}>
                <CalendarDays size={17} aria-hidden="true"/>{tr('calendar')}
                <input type="checkbox" checked={calendar} disabled={!!busy} onChange={e=>setCalendar(e.target.checked)}/>
                <span aria-hidden="true"/>
            </label>
            <div className={styles.divider}>{tr('or')}</div>
            <label className={styles.field}>Email
                <span><Mail size={18} aria-hidden="true"/>
                    <input value={email} placeholder={tr('example')} type="email" autoComplete="email" autoCapitalize="none"
                        readOnly={!!busy} required onChange={e=>setEmail(e.target.value)}/>
                </span>
            </label>
        </>}
        {sent&&<label className={styles.field}>{tr('code')}
            <input className={styles.code} autoFocus value={code} required autoComplete="one-time-code" inputMode="numeric"
                pattern="[0-9]{6}" maxLength={6} readOnly={!!busy} onChange={e=>setCode(e.target.value.replace(/\D/g,''))}/>
            <small>{tr('enter')}</small>
        </label>}
        <button className={styles.primary} disabled={!!busy} type="submit">
            {sent?t('nav_signin'):tr('send')}{busy==='email'?spinner:<ArrowRight size={18}/>}
        </button>
        {error&&<p role="alert" className={styles.error}>{tr(error)}</p>}
        <label className={styles.remember}>
            <input type="checkbox" checked={remember} disabled={!!busy} onChange={e=>setRemember(e.target.checked)}/>
            <span aria-hidden="true"><Check size={14} strokeWidth={3}/></span>{tr('remember')}
        </label>
        {sent?<button type="button" className={styles.change} disabled={!!busy}
            onClick={()=>{setSent(false);setCode('');setError('');}}><ArrowLeft size={15}/>{tr('change')}</button>:
            <details className={styles.help}><summary>{tr('former')}<ChevronDown size={14}/></summary><p>{tr('help')}</p></details>}
    </form>;
}
