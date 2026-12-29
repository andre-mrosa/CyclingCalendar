'use client';
import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {ArrowUpRight,LocateFixed,Navigation2,X} from 'lucide-react';
import {referencePlaces,tripDestination,tripKm} from '../utils/tripDistance';
import {normalizeLocation} from '../utils/eventLocation';
import {drivingMapUrl,validCoordinates} from '../utils/distance';
import styles from './tripDistance.module.css';

const copy={
    open:['Distância até à prova','Distance to the event','Distancia a la prueba','Distance vers l’épreuve'],
    straight:['em linha reta','as the crow flies','en línea recta','à vol d’oiseau'],
    location:['Usar localização atual','Use current location','Usar ubicación actual','Utiliser ma position'],
    select:['Escolher localidade de origem','Choose a starting town','Elegir localidad de origen','Choisir une localité de départ'],
    clear:['Limpar origem','Clear origin','Borrar origen','Effacer le départ'],
    gps:['Localização atual','Current location','Ubicación actual','Position actuelle'],
    error:['GPS indisponível. Escolhe uma localidade.','Location unavailable. Choose a town.','Ubicación no disponible. Elige una localidad.','Position indisponible. Choisis une localité.'],
    note:['Estimativa até à localidade. Confirma a partida com a organização.','Estimate to the town. Check the start with the organiser.','Estimación hasta la localidad. Confirma la salida con la organización.','Estimation jusqu’à la localité. Vérifie le départ auprès de l’organisation.'],
    privacy:['A origem fica só em memória neste separador. Ao abrir o Maps, só enviamos o destino.','Your origin stays in memory in this tab. Only the destination is sent when you open Maps.','El origen queda solo en memoria en esta pestaña. Solo enviamos el destino al abrir Maps.','Le départ reste en mémoire dans cet onglet. Seule la destination est transmise à l’ouverture de Maps.'],
    maps:['Ver trajeto no Google Maps','Get directions in Google Maps','Ver ruta en Google Maps','Voir le trajet dans Google Maps'],
    missing:['Localização insuficiente para calcular a distância.','Not enough location information to estimate the distance.','Ubicación insuficiente para calcular la distancia.','Localisation insuffisante pour estimer la distance.'],
};
const tr=(language,key)=>copy[key][['pt','en','es','fr'].indexOf(language)]||copy[key][0];

// Browser memory only. Do not copy GPS into URLs, favorites, analytics or saved searches.
let origin=null,expires,revision=0;
const listeners=new Set();
function subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);}
function snapshot(){return origin;}
const empty=()=>null;
function reset(){setOrigin(null);}
function setOrigin(value){
    revision++;
    clearTimeout(expires);
    window.removeEventListener('pagehide',reset);
    origin=value;
    if(value){
        window.addEventListener('pagehide',reset);
        if(!value.name)expires=setTimeout(reset,30*60*1000);
    }
    for(const fn of listeners)fn();
}
const useOrigin=()=>useSyncExternalStore(subscribe,snapshot,empty);
const summary=(km,lang)=>(km===0?'< 1':'≈ '+km)+' km '+tr(lang,'straight');

export function TripHint({event,language}){
    const from=useOrigin();
    if(!from)return null;
    const dest=tripDestination(event),km=tripKm(from,dest);
    return km===null?null:<span className={styles.hint} title={(from.name||tr(language,'gps'))+' → '+dest.name}>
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
    const km=tripKm(from,dest);
    function locate(){
        const request=revision;
        setState('busy');
        const finish=point=>{
            if(!mounted.current)return;
            if(request!==revision){setState('');return;}
            if(!validCoordinates(point)){setState('error');return;}
            setOrigin(point);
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
            <strong>{from?(from.name||text('gps'))+' → ':''}{dest.name}</strong>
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
            <a href={drivingMapUrl(null,dest)} target="_blank" rel="noopener noreferrer">{text('maps')} <ArrowUpRight size={15}/></a>
            <small>{text('privacy')} <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a></small>
        </div>}
    </details>;
}
