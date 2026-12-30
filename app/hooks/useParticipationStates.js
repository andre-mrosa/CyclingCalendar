'use client';
import {useUser} from '@/app/components/SessionProvider';
import {useMemo} from 'react';
import {usePathname} from 'next/navigation';
import useSWR, {useSWRConfig} from 'swr';
import {fetchJsonDeadline} from '../utils/fetchJsonDeadline';
import {useStoredString,readStored,writeStored} from './useBrowserState';
import {takeInitial} from '../utils/initialAccount';
import {updateSeason} from '../utils/participationPlan';

const EMPTY=[];
const localKey='cycling_guest_plan_v1';
const path='/api/planning/states';
const seasonPath=path+'?season=1';

function localData(raw) {
    try {
        const value=JSON.parse(raw);
        if(Array.isArray(value?.states)&&Array.isArray(value?.weekends)) return value;
    } catch { /* No local plan yet. */ }
    return {states:EMPTY,weekends:EMPTY};
}

export function participationFor(event,states=EMPTY){
    const aliases=[event.id,...(event._allIds||[])];
    return states.find(row=>aliases.includes(row.eventId));
}

export function useParticipationStates(){
    const {user,isLoaded}=useUser();
    const personal=['/minhas-provas','/agenda','/favoritos'].includes(usePathname());
    const raw=useStoredString(user?'cycling_no_guest_plan':localKey,'');
    const guest=useMemo(()=>localData(raw),[raw]);
    const {mutate:other}=useSWRConfig();
    const {data,error,mutate}=useSWR(user?[personal?seasonPath:path,user.id]:null,async([url])=>{
        const initial=takeInitial(user.id,'planning',personal);
        if(initial)return initial;
        const {response,data:body}=await fetchJsonDeadline(url,{cache:'no-store'});
        if(!response.ok||!Array.isArray(body?.states))throw Error();
        return body;
    },{dedupingInterval:60000,revalidateOnFocus:true,focusThrottleInterval:180000});

    async function save(change) {
        if(!isLoaded)throw Error('Session pending');
        if(!user){
            const updates=change.choices??(change.sunday?[]:[change]);
            const next=updateSeason(localData(readStored(localKey)),{...change,states:updates});
            const value=JSON.stringify(next);
            // Do not falsely confirm a private edit if storage is unavailable or full.
            localStorage.setItem(localKey,value);
            writeStored(localKey,value);
            window.dispatchEvent(new Event('cycling-storage'));
            return;
        }
        const {response,data:result}=await fetchJsonDeadline(path,{
            method:'PUT',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({...change,account:user.id})
        });
        if(!response.ok||!result?.success)throw Error('Could not save');
        await mutate(current=>updateSeason(current,result),{revalidate:false});
        if(!change.sunday)await other([personal?path:seasonPath,user.id],current=>{
            if(!current)return current;
            const updated=updateSeason(current,result);
            if(personal)updated.states=updated.states.map(({eventId,status,role})=>({eventId,status,role}));
            return updated;
        },{revalidate:false});
    }
    const value=user?data:guest;
    return {user,data,states:value?.states||EMPTY,weekends:value?.weekends||EMPTY,error,mutate,save};
}
