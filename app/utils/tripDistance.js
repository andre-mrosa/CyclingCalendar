import {places} from './ptPlaces.js';
import {normalizeLocation} from './eventLocation.js';
import {calculateDistance,validCoordinates} from './distance.js';

const districts={'02':'aveiro','03':'beja','04':'braga','05':'braganca','06':'castelo branco','07':'coimbra','08':'evora','09':'faro','10':'madeira','11':'guarda','13':'leiria','14':'lisboa','16':'portalegre','17':'porto','18':'santarem','19':'setubal','20':'viana do castelo','21':'vila real','22':'viseu','23':'acores'};
export const referencePlaces=new Map(places.map(([name,lat,lng,code,parent],index)=>[
    normalizeLocation(name),{name,lat,lng,index,district:districts[code],parent:normalizeLocation(parent)}
]));

// Never guess from a race name, an organiser, a region, or the last district
// of an otherwise unknown address. This is a locality, not a starting pin.
export function tripDestination(event){
    const parts=String(event?.distrito||'').split(',').map(normalizeLocation).filter(Boolean);
    if(parts.at(-1)==='portugal')parts.pop();
    if(!parts.length)return null;
    if(parts.length>1&&/^(parque|praca|largo|junta de freguesia|quartel|museu|velodromo|centro desportivo|sociedade filarmonica|parking|expotorres)\b/.test(parts[0])){
        // A venue followed only by the district isn't enough to locate it.
        if(parts.length===2&&Object.values(districts).includes(parts[1]))return null;
        parts.shift();
    }
    const key=parts.shift().replace(/^s (joao de ver|miguel de acha)$/,'sao $1');
    const dest=referencePlaces.get(key);
    if(!dest||parts.some(part=>part!==dest.district&&part!==dest.parent&&part!==key))return null;
    return dest;
}

export const roadAsset='/roads-e6457eab.bin';

export function nearestOrigin(point){
    if(!validCoordinates(point))return null;
    // GPS is used solely to select a nearby reference town. Never expose the fix.
    let nearest=null,best=9;
    for(const place of referencePlaces.values()){
        const delta=calculateDistance(point.lat,point.lng,place.lat,place.lng);
        if(delta<best){nearest=place;best=delta;}
    }
    return nearest;
}

export function tripKm(origin,dest,roads){
    const n=places.length;
    if(!Number.isInteger(origin?.index)||!Number.isInteger(dest?.index)||
        origin.index<0||origin.index>=n||dest.index<0||dest.index>=n||
        origin.index===dest.index||roads?.byteLength!==2*n*n)return null;
    const value=roads.getUint16(2*(origin.index*n+dest.index),true);
    return value?Math.max(1,Math.round(value/10)):null;
}
