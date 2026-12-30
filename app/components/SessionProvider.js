'use client';
import {createContext,useContext,useMemo,useRef,useState,cloneElement} from 'react';
import {useRouter} from 'next/navigation';
import { CalendarCheck, CalendarPlus, LogOut, RefreshCw, UserRound, X } from 'lucide-react';
import {calendarConnection,calendarKey,fetchCalendar} from '../utils/calendarConnection';
import {fetchJsonDeadline} from '../utils/fetchJsonDeadline';
import useSWR from 'swr';
import {useTranslation} from '../i18n/useTranslation';
import {seedAccount} from '../utils/initialAccount';
import {loginText} from '../i18n/loginCopy';

const Session=createContext(null);
export const useUser=()=>useContext(Session);
export async function accountRequest(path,body) {
    const response=await fetch(path,{cache:'no-store',...(body?{method:'POST',
        headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
    if(!response.ok)throw Object.assign(Error('Account request failed'),{status:response.status});
    return response.json();
}
export default function SessionProvider({children}) {
    const first=useRef(true);
    const {data,error,mutate}=useSWR('/api/account/profile',async path=>{
        if(!document.cookie.split(/;\s*/).includes('cycling_active=1'))return {user:null};
        const page=window.location.pathname;
        const mode=['/minhas-provas','/agenda','/favoritos'].includes(page)?'season':
            /^\/(?:nacionais|internacionais|tacas|regionais|lazer|provas\/[^/]+)?$/.test(page)?'list':'';
        const start=first.current&&mode;
        first.current=false;
        const {response,data}=await fetchJsonDeadline(path+(start?'?start='+mode:''),{cache:'no-store'},{milliseconds:8000});
        if(!response.ok)throw Error('Profile unavailable');
        if(start)seedAccount(data.user?.id,data.initial);
        return {user:data.user};
    },{
        dedupingInterval:30000,focusThrottleInterval:60000,errorRetryCount:1,
    });
    const value=useMemo(()=>{
        const profile=data?.user;
        const user=profile?{...profile,async update({unsafeMetadata}){
            const {favorites,favoriteEditionExclusions}=unsafeMetadata;
            await accountRequest('/api/account/profile',{userId:profile.id,favorites,favoriteEditionExclusions});
            await mutate(old=>old?.user?.id===profile.id?{user:{...old.user,unsafeMetadata}}:old,{revalidate:false});
        }}:null;
        return {user,isLoaded:!!data||!!error,isSignedIn:!!user};
    },[data,error,mutate]);
    return <Session.Provider value={value}>{children}</Session.Provider>;
}
export function Show({when,children}){
    const {isSignedIn,isLoaded}=useUser();
    return isLoaded && isSignedIn===(when==='signed-in')?children:null;
}
export function SignInButton({children}) {
    const router=useRouter();
    return cloneElement(children,{onClick:()=>router.push('/sign-in?next='+encodeURIComponent(location.pathname+location.search+location.hash))});
}

export function AccountButton({settings,help}){
    const {t,language}=useTranslation(),tr=k=>loginText(language,k);
    const {user}=useUser();
    const modal=useRef(null);
    const [opened,setOpened]=useState(false),[failed,setFailed]=useState(false);
    const {data:devices,mutate,error}=useSWR(opened&&user?['/api/account/devices',user.id]:null,([path])=>accountRequest(path));
    // Reuse the agenda cache for this account, without fetching events on menu open.
    const agenda=useSWR(calendarKey(opened&&user?.calendarConnected?user.id:null),fetchCalendar,{
        revalidateOnMount:false,revalidateOnFocus:false,revalidateOnReconnect:false,shouldRetryOnError:false,
    });
    const connection=calendarConnection(user,agenda.data,agenda.error);
    const close=()=>modal.current?.close();
    async function connect(){
        setFailed(false);
        try {
            const result=await accountRequest('/api/auth/link-social',{path:location.pathname+location.search});
            location.assign(result.url);
        } catch {setFailed(true);}
    }
    async function end(id){
        setFailed(false);
        try{
            if (!id) {
                await accountRequest('/api/auth/sign-out',{});
                seedAccount(null);
                try{
                    sessionStorage.removeItem('cc_agenda_cursor_'+user.id);
                    localStorage.removeItem('cycling_agenda_'+user.id);
                }catch{}
                window.location.replace('/');
            } else {
                await accountRequest('/api/account/devices',{id});
                await mutate();
            }
        } catch {setFailed(true);}
    }
    const button='text-left py-2 font-semibold hover:underline';
    return <>
        <button type="button" className="rounded-full bg-brand-soft text-brand w-9 h-9 flex items-center justify-center" aria-label={t('nav_account')}
            onClick={()=>{setOpened(true);modal.current.showModal();}}><UserRound size={19}/></button>
        <dialog ref={modal} aria-label={t('nav_account')} onClose={()=>setOpened(false)}
            className="m-auto bg-canvas text-ink border border-current/20 rounded-2xl p-6 w-[min(92vw,26rem)] max-h-[85dvh] backdrop:bg-black/50 text-sm text-left whitespace-normal">
            <div className="flex items-center justify-between gap-4">
                <strong className="text-lg">{t('nav_account')}</strong><button aria-label={tr('close')} onClick={close}><X size={20}/></button>
            </div>
            <p className="text-muted break-all mb-4">{user?.primaryEmailAddress?.emailAddress}</p>
            <div className="grid">
                <button className={button} onClick={()=>{close();settings();}}>{t('nav_settings')}</button>
                <button className={button} onClick={()=>{close();help();}}>{t('nav_help')}</button>
                {connection==='connected'?(
                    <span className="flex items-center gap-2 py-2 text-brand font-semibold">
                        <CalendarCheck size={17} aria-hidden="true"/>{tr('connected')}
                    </span>
                ):connection&&(
                    <button type="button" className={button+' flex items-center gap-2'} disabled={agenda.isValidating}
                        onClick={connection==='checkCalendar'?()=>agenda.mutate():connect}>
                        {connection==='calendar'?<CalendarPlus size={17} aria-hidden="true"/>:<RefreshCw size={17} aria-hidden="true"/>}
                        {tr(connection)}
                    </button>
                )}
            </div>
            <h3 className="mt-4 mb-2 font-bold">{tr('devices')}</h3>
            {devices?.map(d=><div key={d.id} className="flex gap-3 justify-between py-2 border-t border-current/10 items-center text-xs">
                <span>{d.userAgent?.match(/Android|iPhone|iPad|Windows|Macintosh|Linux/i)?.[0]||'Web'} · {new Date(d.createdAt).toLocaleDateString(language)}</span>
                {d.current?<span>{tr('current')}</span>:<button className="underline" onClick={()=>end(d.id)}>{tr('revoke')}</button>}
            </div>)}
            {(failed||error)&&<p role="alert">{tr('failure')}</p>}
            <button type="button" className="flex gap-2 items-center text-brand mt-4 font-bold" onClick={()=>end()}><LogOut size={16}/>{tr('logout')}</button>
        </dialog>
    </>;
}
