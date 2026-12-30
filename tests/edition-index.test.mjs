import test from 'node:test';
import assert from 'node:assert/strict';
import {buildEditionIndex,restoreEditions,calendarEditions} from '../app/utils/editionIndex.js';
import {createCatalogueStore,publicRows} from '../app/utils/browserCatalogue.js';
import {mergeEvents} from '../app/utils/mergeEvents.js';
import {toPublicEvent} from '../app/lib/publicEvent.js';

const race={id:'fpc',title:'Douro Granfondo',date:'03 MAI 2027',sortDate:'2027-05-03',source:'FPC',link:'https://www.fpciclismo.pt/calendario'};
const events=[race,{...race,id:'sg',source:'Stop and Go',link:'https://stopandgo.net/events/raid',distrito:'Porto'},
    {...race,id:'another',title:'BTT Leiria',date:'06 JUN 2027',sortDate:'2027-06-06'}].map(toPublicEvent);
const merged=mergeEvents(events);
const index=buildEditionIndex(events,merged);
test('the public index restores exact identities after disk reload, with safe fallback for split groups',async()=>{
    assert.equal(merged.length,2);
    let value;
    const disk=async data=>data?(value=structuredClone(data)):value;
    const download=async()=>({revision:'1',events,index});
    await createCatalogueStore({disk,download}).read();
    const reloaded=await createCatalogueStore({disk,download:()=>assert.fail('downloaded twice')}).read();
    const all=publicRows(reloaded,'all',['FPC','Stop and Go']);
    assert.deepEqual(calendarEditions(all,()=>assert.fail('unnecessary merge')),merged);
    const filtered=publicRows(reloaded,'2027',['FPC']);
    assert.equal(restoreEditions(filtered,index),null);
    const only=calendarEditions(filtered,toPublicEvent);
    assert.deepEqual(only,mergeEvents(filtered));
    assert.equal(only,calendarEditions(filtered,()=>assert.fail('repeated matching')));
    assert.equal(only[0].link,race.link);
});
test('a missing or malformed index never removes the raw rows',async()=>{
    for(const bad of [undefined,{...index,merged:[{}]},{...index,count:0}]) {
        const source=createCatalogueStore({disk:async()=>null,download:async()=>({revision:'2',events:structuredClone(events),index:bad})});
        const rows=publicRows(await source.read(),'all',['FPC','Stop and Go']);
        assert.deepEqual(calendarEditions(rows,toPublicEvent),merged);
    }
});
