import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {places} from '../app/utils/ptPlaces.js';
import {referencePlaces,tripDestination,tripKm,roadAsset,nearestOrigin} from '../app/utils/tripDistance.js';
import {drivingMapUrl,validCoordinates} from '../app/utils/distance.js';
import {readConsent} from '../app/utils/consentRequest.js';

const data=readFileSync(new URL('../public'+roadAsset,import.meta.url));
const roads=new DataView(data.buffer,data.byteOffset,data.byteLength);
const destination=distrito=>tripDestination({distrito});
test('local place list covers the mainland and islands with distinct references',()=>{
    assert.equal(referencePlaces.size,327);
    assert.equal([...referencePlaces.values()].filter(r=>!r.parent).length,308);
    for(const place of referencePlaces.values()){
        assert.ok(validCoordinates(place));
        assert.ok(place.lat>32&&place.lat<43&&place.lng> -32&&place.lng< -6);
        assert.ok(place.district);
    }
    assert.ok(destination('Funchal').lat>32.6);
    assert.ok(destination('Sintra').lat>38.75);
    assert.equal(tripKm(destination('Lagoa (Algarve)'),destination('Lagoa (Açores)'),roads),null);
});
test('published locality is matched exactly and compatible suffixes are checked',()=>{
    for(const [label,name] of [['  TOMAR , Portugal','Tomar'],['Parking Portas de Sula, Luso , Aveiro','Luso'],['Sangalhos, Anadia','Sangalhos'],['S. João de Ver','São João de Ver'],['Àgueda','Águeda'],['Velódromo Nacional, Sangalhos, Anadia','Sangalhos'],['Tavira, Faro','Tavira']]){
        assert.equal(destination(label)?.name,name);
    }
});
test('ambiguous venues, regions, title matches, and unverified event coordinates cannot generate a distance',()=>{
    for(const distrito of [null,'','Virtual','A Definir','Tbc','Algarve','Madeira','Lagoa','Porto e Lisboa','Lisboa, Porto','Fátima, Lisboa','Póvoa','Palmeira, Braga','Porto, Espanha','Parque, Lisboa']){
        assert.equal(tripDestination({distrito,title:'Volta a Tomar',regiao:'Tomar',lat:42,lng:-7}),null);
    }
    assert.equal(tripKm(destination('Porto'),null),null);
    assert.equal(tripKm({lat:Infinity,lng:0},destination('Porto')),null);
});
test('road table corresponds to the same ordered references and uses directed driving routes',()=>{
    assert.equal(createHash('sha256').update(JSON.stringify(places)).digest('hex'),'e6c5f71fd987872a64f301e147c9a02e8c31b21d68cbe5847d5ffe82b479ee23');
    assert.equal(roadAsset,'/roads-'+createHash('sha256').update(data).digest('hex').slice(0,8)+'.bin');
    const a=destination('Lisboa'),b=destination('Porto');
    assert.equal(tripKm(a,b,roads),310);
    assert.equal(tripKm(b,a,roads),312);
    assert.equal(tripKm(a,destination('Tomar'),roads),135);
    assert.equal(tripKm(destination('Machico'),destination('Funchal'),roads)>15,true);
    assert.equal(tripKm(a,destination('Funchal'),roads),null);
    assert.equal(tripKm(b,b,roads),null);
    assert.equal(tripKm(a,b),null);
    assert.equal(tripKm(a,b,new DataView(new ArrayBuffer(16))),null);
    assert.equal(nearestOrigin({lat:38.721,lng:-9.148}).name,'Lisboa');
    assert.equal(nearestOrigin({lat:49,lng:2}),null);
    assert.equal(new URL(drivingMapUrl(null,b)).searchParams.has('origin'),false);
    assert.ok(new URL(drivingMapUrl(a,b)).searchParams.has('origin'));
});
test('simultaneous consent reads share one request without caching a previous choice or failure',async t=>{
    const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({choice:'rejected'}));
    const result=await Promise.all([readConsent(),readConsent()]);
    assert.equal(mock.mock.callCount(),1);
    assert.deepEqual(result,[{choice:'rejected'},{choice:'rejected'}]);
    mock.mock.mockImplementation(async()=>new Response(null,{status:503}));
    await assert.rejects(readConsent());
    mock.mock.mockImplementation(async()=>Response.json({choice:'accepted'}));
    assert.deepEqual(await readConsent(),{choice:'accepted'});
    assert.equal(mock.mock.callCount(),3);
});
