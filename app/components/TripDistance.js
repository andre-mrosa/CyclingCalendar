'use client';
import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {ArrowUpRight,LocateFixed,Navigation2,X} from 'lucide-react';
import {referencePlaces,tripDestination,tripKm,nearestOrigin,roadAsset} from '../utils/tripDistance';
import {normalizeLocation} from '../utils/eventLocation';
import {drivingMapUrl} from '../utils/distance';
import styles from './tripDistance.module.css';

const copy={
    open:['Distância até à prova','Distance to the event','Distancia a la prueba','Distance vers l’épreuve'],
    road:['por estrada','by car','por carretera','par la route'],
    noRoute:['Sem estimativa entre estas localidades. Confirma o trajeto no Maps.','No estimate between these towns. Check Maps for directions.','Sin estimación entre estas localidades. Consulta Maps.','Pas d’estimation entre ces localités. Consulte Maps.'],
    loading:['A consultar percurso…','Loading route…','Consultando ruta…','Recherche de l’itinéraire…'],
    location:['Usar localização atual','Use current location','Usar ubicación actual','Utiliser ma position'],
    select:['Escolher localidade de origem','Choose a starting town','Elegir localidad de origen','Choisir une localité de départ'],
    clear:['Limpar origem','Clear origin','Borrar origen','Effacer le départ'],
    gps:['Localidade próxima','Nearby town','Localidad cercana','Localité proche'],
    error:['Não foi possível identificar uma localidade próxima. Escolhe a origem.','No nearby town found. Select a starting town.','No se encontró una localidad cercana. Elige el origen.','Aucune localité proche trouvée. Choisis un départ.'],
    note:['Ida de carro entre centros de localidades, sem trânsito em tempo real. Confirma o local de partida da prova.','One-way drive between town centres without live traffic. Check the event start point.','Ida en coche entre centros urbanos, sin tráfico en directo. Confirma la salida de la prueba.','Aller en voiture entre centres de localités, sans trafic en direct. Vérifie le départ de l’épreuve.'],
    privacy:['O GPS fica neste dispositivo. Ao abrir o Maps enviamos o destino e, se escolhida à mão, a origem.','GPS stays on this device. Opening Maps shares the destination and any manually selected origin.','El GPS queda en el dispositivo. Al abrir Maps se envían el destino y el origen elegido a mano.','Le GPS reste sur cet appareil. Maps reçoit la destination et le départ sélectionné manuellement.'],
    maps:['Ver trajeto no Google Maps','Get directions in Google Maps','Ver ruta en Google Maps','Voir le trajet dans Google Maps'],
    missing:['Localização insuficiente para calcular a distância.','Not enough location information to estimate the distance.','Ubicación insuficiente para calcular la distancia.','Localisation insuffisante pour estimer la distance.'],
};
const tr=(language,key)=>copy[key][['pt','en','es','fr'].indexOf(language)]||copy[key][0];

// Browser memory only. Do not copy GPS into URLs, favorites, analytics or saved searches.
let origin=null,expires,revision=0,roads,loading;
async function loadRoads(){
    const response=await fetch(roadAsset,{credentials:'omit'});
    if(!response.ok)throw Error('Roads unavailable');
    const data=await response.arrayBuffer();
    if(data.byteLength!==2*referencePlaces.size**2)throw Error('Incomplete road data');
    return new DataView(data);
}
const listeners=new Set();
function subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);}
function snapshot(){return origin;}
const empty=()=>null;
function reset(){setOrigin(null);}
function setOrigin(value){
    revision++;
    clearTimeout(expires);
    window.removeEventListener('pagehide',reset);
    origin=value&&{...value,pending:!roads};
    if(value){
        window.addEventListener('pagehide',reset);
        if(value.gps)expires=setTimeout(reset,30*60*1000);
        if(!roads&&!loading){
            loading=loadRoads().then(result=>{roads=result;}).catch(()=>{}).finally(()=>{
                loading=null;
                if(origin){
                    origin={...origin,pending:false};
                    for(const fn of listeners)fn();
                }
            });
        }
    }
    for(const fn of listeners)fn();
}
const useOrigin=()=>useSyncExternalStore(subscribe,snapshot,empty);
const summary=(km,lang)=>'≈ '+km+' km '+tr(lang,'road');

export function TripHint({event,language}){
    const from=useOrigin();
    if(!from)return null;
    const dest=tripDestination(event),km=tripKm(from,dest,roads);
    return km===null?null:<span className={styles.hint} title={from.name+' → '+dest.name}>
        <Navigation2 size={13} aria-hidden="true"/>{summary(km,language)}
    </span>;
}

export default function TripDistance({event,language,showMissing=false}){
    const [expanded,setExpanded]=useState(false);
    const [state,setState]=useState('');
    const mounted=useRef(false);
    useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
    const from=useOrigin();
    const text=k=>tr(language,k);
    const dest=tripDestination(event);
    if(!dest)return showMissing?<p className={styles.missing}>{text('missing')}</p>:null;
    const km=tripKm(from,dest,roads);
    function locate(){
        const request=revision;
        setState('busy');
        const finish=point=>{
            if(!mounted.current)return;
            if(request!==revision){setState('');return;}
            const town=nearestOrigin(point);
            if(!town){setState('error');return;}
            setOrigin({...town,gps:true});
            setState('');
        };
        try{
            navigator.geolocation.getCurrentPosition(({coords})=>finish({
                lat:Number(coords.latitude.toFixed(3)),lng:Number(coords.longitude.toFixed(3))
            }),()=>finish(null),{enableHighAccuracy:false,timeout:10000,maximumAge:120000});
        }catch{finish(null);}
    }
    return <details className={styles.trip} onToggle={e=>setExpanded(e.currentTarget.open)}>
        <summary><Navigation2 size={15} aria-hidden="true"/>{km===null?text('open'):summary(km,language)}</summary>
        {expanded&&<div className={styles.content}>
            <strong>{from?.gps&&text('gps')+' · '}{from&&from.name+' → '}{dest.name}</strong>
            {from&&km===null&&<small role="status">{text(from.pending?'loading':'noRoute')}</small>}
            <small>{text('note')}</small>
            <select aria-label={text('select')} value={from?.name||''} onChange={e=>{
                setOrigin(referencePlaces.get(normalizeLocation(e.target.value))||null);setState('');
            }}>
                <option value="">{text('select')}</option>
                {[...referencePlaces].map(([key,{name}])=><option key={key} value={name}>{name}</option>)}
            </select>
            <div className={styles.actions}>
                <button type="button" disabled={state==='busy'} aria-busy={state==='busy'} onClick={locate}><LocateFixed size={16}/>{text('location')}{state==='busy'?'…':''}</button>
                {from&&<button type="button" onClick={()=>{reset();setState('');}}><X size={15}/>{text('clear')}</button>}
            </div>
            {state==='error'&&<small role="alert">{text('error')}</small>}
            <a href={drivingMapUrl(from?.gps?null:from,dest)} target="_blank" rel="noopener noreferrer">{text('maps')} <ArrowUpRight size={15}/></a>
            <small>{text('privacy')} <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors · ODbL</a></small>
        </div>}
    </details>;
}
