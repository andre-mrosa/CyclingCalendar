import {places} from './ptPlaces.js';
import {normalizeLocation} from './eventLocation.js';
import {calculateDistance,validCoordinates} from './distance.js';

const districts={'02':'aveiro','03':'beja','04':'braga','05':'braganca','06':'castelo branco','07':'coimbra','08':'evora','09':'faro','10':'madeira','11':'guarda','13':'leiria','14':'lisboa','16':'portalegre','17':'porto','18':'santarem','19':'setubal','20':'viana do castelo','21':'vila real','22':'viseu','23':'acores'};
export const referencePlaces=new Map(places.map(([name,lat,lng,code,parent])=>[
    normalizeLocation(name),{name,lat,lng,district:districts[code],parent:normalizeLocation(parent)}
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

export function tripKm(origin,dest){
    if(!validCoordinates(origin)||!validCoordinates(dest))return null;
    return calculateDistance(origin.lat,origin.lng,dest.lat,dest.lng);
}
