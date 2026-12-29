import test from 'node:test';
import assert from 'node:assert/strict';
import {referencePlaces,tripDestination,tripKm} from '../app/utils/tripDistance.js';
import {drivingMapUrl,validCoordinates} from '../app/utils/distance.js';
import {readConsent} from '../app/utils/consentRequest.js';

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
    assert.ok(tripKm(destination('Lagoa (Algarve)'),destination('Lagoa (Açores)'))>1400);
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
test('straight line uses only the two local reference points. Maps receives no origin',()=>{
    const a=destination('Lisboa'),b=destination('Porto');
    assert.ok(tripKm(a,b)>265&&tripKm(a,b)<285);
    assert.equal(tripKm(b,b),0);
    assert.equal(tripKm(a,b),tripKm(b,a));
    assert.equal(new URL(drivingMapUrl(null,b)).searchParams.has('origin'),false);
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
