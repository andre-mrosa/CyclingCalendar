import {fetchJsonDeadline} from './fetchJsonDeadline.js';
import {rememberEditions} from './editionIndex.js';
import {selectCalendarSources} from '../lib/calendarSources.js';

// This database contains only the public projection. Never store account or
// Google data here. Failure to open it must not block first paint.
function storage(value){
    return new Promise((resolve,reject)=>{
        const request=indexedDB.open('cycling-public-v1',1);
        const timer=setTimeout(()=>reject(Error('Storage timeout')),1200);
        const finish=result=>{clearTimeout(timer);resolve(result);};
        request.onupgradeneeded=()=>request.result.createObjectStore('snapshots');
        request.onerror=()=>finish(null);
        request.onsuccess=()=>{
            const db=request.result;
            try {
                const tx=db.transaction('snapshots',value?'readwrite':'readonly');
                const store=tx.objectStore('snapshots');
                const op=value?store.put(value,'all'):store.get('all');
                tx.oncomplete=()=>finish(op.result);
                tx.onabort=()=>finish(null);
            }catch{finish(null);}
            finally{db.close();}
        };
    });
}
const valid=data=>typeof data?.revision==='string' && data.revision.length>0 &&
    Array.isArray(data.events)&&data.events.length>0&&data.events.every(row=>
        typeof row?.id==='string'&&typeof row.title==='string'&&typeof row.date==='string');

const indexes = new WeakMap();
function rememberSnapshot(data) {
    if (data.index?.count === data.events.length) indexes.set(data.events, data.index);
    return data;
}

export function publicRows(events,years,sources){
    const rows=selectCalendarSources(events,sources);
    const target=years.split(',');
    const selected=years==='all'?rows:rows.filter(row=>target.some(y=>row.date.includes(y)||row.sortDate?.startsWith(y+'-')));
    if (indexes.has(events)) rememberEditions(selected, indexes.get(events));
    return selected;
}

export function createCatalogueStore({disk=storage,download=async()=>{
    const {response,data}=await fetchJsonDeadline('/catalogo.json',{credentials:'omit'});
    if(!response.ok||!valid(data))throw Error('Invalid public catalogue');
    return data;
},now=Date.now}={}){
    let current,initial,pending,expected;
    const stale=()=>!current||(expected?current.revision!==expected:
        !Number.isFinite(current.checked)||now()-current.checked>=1800000||current.checked>now());
    async function read(force=false){
        initial??=Promise.resolve().then(()=>disk()).then(data=>{if(valid(data))current=rememberSnapshot(data);}).catch(()=>{});
        await initial;
        if(!force&&!stale())return current.events;
        if(!pending){
            pending=Promise.resolve().then(download).then(data=>{
                if(!valid(data))throw Error('Invalid public catalogue');
                current=rememberSnapshot({revision:data.revision,events:data.events,...(data.index && {index:data.index}),checked:now()});
                void Promise.resolve().then(()=>disk(current)).catch(()=>{});
                return current.events;
            }).finally(()=>{pending=null;});
        }
        return pending;
    }
    return {read,expect(revision){expected=revision;return stale()&&!pending;}};
}
export const catalogue=createCatalogueStore();
