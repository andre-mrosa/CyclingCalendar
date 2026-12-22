import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {startupScript} from '../app/lib/startup.js';
import {plannedEntries,findCalendarConflict} from '../app/utils/calendarEntries.js';
import {eventLabel} from '../app/i18n/eventLabels.js';
import {filterEvents} from '../app/utils/filterEvents.js';
import {monthGridDays} from '../app/utils/calendarPresentation.js';

function boot(state,query='',blocked=false){
    const redirects=[],document={documentElement:{dataset:{}}};
    const store=new Map();
    const window={navigator:{language:'en-GB'},location:{href:'https://example.test/'+query,replace:path=>redirects.push(path)},
        sessionStorage:{getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value)},
        localStorage:{getItem(){if(blocked)throw Error('disabled');return JSON.stringify({state});}},
        setTimeout:fn=>{window.release=fn;}};
    const start=()=>vm.runInNewContext(startupScript,{window,document,URL});
    start();
    return {window,document,redirects,start};
}
test('saved language and initial page apply before hydration, only once and within the allowlist',()=>{
    const {window,document,redirects,start}=boot({language:'fr',defaultPage:'/favoritos'});
    assert.equal(document.documentElement.lang,'fr');
    assert.equal(document.documentElement.dataset.ccBoot,'pending');
    start();
    assert.deepEqual(redirects,['/minhas-provas']);
    window.release();assert.equal(document.documentElement.dataset.ccBoot,undefined);
    for(const url of ['?filters=demo','?event=one','#prova'])assert.deepEqual(boot({defaultPage:'/regionais'},url).redirects,[]);
    for(const page of ['https://outside.test','//outside.test','/admin','/api/events','/'])assert.deepEqual(boot({defaultPage:page}).redirects,[]);
    assert.equal(boot({},'',true).document.documentElement.lang,'en');
});
const entry={id:'a',_allIds:['old-a'],title:'A',date:'9 a 10 JAN 2027'};
const race={id:'b',title:'B',date:'10 JAN 2027'};
test('a calendar day keeps all races, overlapping ranges and registration reminders',()=>{
    const days=monthGridDays('2027-01',[entry,race,{id:'c',date:'31 DEZ 2026 a 10 JAN 2027'},{id:'d',date:'— JAN 2027'}],[{day:'2027-01-10'}]);
    const cell=days.find(row=>row.day==='2027-01-10');
    assert.deepEqual(cell.events.map(event=>event.id),['a','b','c']);
    assert.equal(cell.milestones.length,1);
    assert.equal(days.find(row=>row.day==='2027-01-11').events.length,0);
});
test('race conflicts work for saved rides, even with no Google account and when both are marked',()=>{
    const overlap=plannedEntries([entry,race],()=>true);
    assert.deepEqual(findCalendarConflict(entry,overlap),{hasConflict:true,conflictingTitle:'B',date:'2027-01-10'});
    assert.deepEqual(findCalendarConflict(race,overlap),{hasConflict:true,conflictingTitle:'A',date:'2027-01-10'});
    const google={'old-a':{title:'A',allDay:true,start:'2027-01-09',end:'2027-01-11'}};
    assert.equal(findCalendarConflict(entry,plannedEntries([entry],()=>true,google)).hasConflict,false);
    assert.equal(findCalendarConflict(race,plannedEntries([entry],()=>false,google)).hasConflict,true);
    for(const other of [{...entry,title:'A cancelada'},{...entry,date:'— JAN 2027'},{...entry,date:'11 JAN 2027'}]){
        assert.equal(findCalendarConflict(race,plannedEntries([other],()=>true)).hasConflict,false);
    }
    assert.equal(findCalendarConflict(race,{'old-a':{start:'2027-01-10',allDay:true}}).hasConflict,true);
});
test('localized race descriptions support search without changing official names',()=>{
    const ride={title:'Passeio BTT feminino',tag:'BTT'};
    const championship={title:'Campeonato Nacional de Ciclocrosse',tag:'Ciclocrosse'};
    assert.equal(eventLabel(ride,'BTT','en'),"Women's MTB ride");
    for(const searchTerm of ['women’s mtb ride','passeio feminino','randonnée VTT','ruta femenina'])assert.deepEqual(filterEvents([ride,championship],{searchTerm}),[ride]);
    assert.deepEqual(filterEvents([ride,championship],{searchTerm:'national cyclocross'}),[championship]);
    assert.equal(ride.title,'Passeio BTT feminino');
});
