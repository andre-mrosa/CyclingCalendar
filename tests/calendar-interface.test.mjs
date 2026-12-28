import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarResults, monthCollection, nextPersonalEvent, publishedLocationOptions, calendarReturnPath, upcomingRelatedEvents, withCalendarAliases } from '../app/utils/calendarInterface.js';
import { calendarMarked } from '../app/utils/registrationReminders.js';

test('calendar state follows an edition across direct links without changing the displayed record', () => {
    const catalogue = [{id:'new',_allIds:['new','old'],title:'Current listing'}];
    for (const id of ['old','new']) {
        const event=withCalendarAliases({id,title:'Source record'},catalogue);
        assert.equal(event.id,id);
        assert.equal(event.title,'Source record');
        for (const prior of ['old','new']) assert.equal(calendarMarked(new Set([prior]),id,'event',event._allIds),true);
    }
    assert.deepEqual(withCalendarAliases({id:'another'},catalogue),{id:'another'});
    const race=withCalendarAliases({id:'old',date:'17 ABR 2027 a 18 ABR 2027'},[{...catalogue[0],date:'18 ABR 2027',sortDate:'2027-04-18'}]);
    assert.equal(race.date,'18 ABR 2027');
    assert.equal(race.sortDate,'2027-04-18');
});
import { filterEvents } from '../app/utils/filterEvents.js';
import { normalizeSearch, savedSearchMatches } from '../app/utils/savedSearches.js';
import { removePersonalEvent } from '../app/utils/personalCollection.js';

const race = (id, date, extras = {}) => ({ id, title: 'Prova BTT ' + id, date, tag: 'BTT', ...extras });
test('cancelled races stay saved but cannot headline the next race', () => {
    const cancelled = race('cancelled', '03 NOV 2026', { title: 'Volta cancelada' });
    const next = race('valid', '04 NOV 2026');
    const saved = [cancelled, next];
    assert.equal(nextPersonalEvent(saved, '2026-11-02', () => 'going'), next);
    assert.equal(nextPersonalEvent([cancelled], '2026-11-02', () => 'registered'), null);
    assert.deepEqual(monthCollection(saved, '2026-11'), [cancelled, next]);
});
test('monthly presentation retains ongoing ranges and unknown dates without inventing a calendar day', () => {
    const events = [race('ongoing', '30 OUT a 04 NOV 2026'), race('next', '08 NOV 2026'), race('later', '05 DEZ 2026'), race('unknown', 'Por confirmar')];
    assert.deepEqual(monthCollection(events, '2026-11', null, true).map(e => e.id), ['ongoing', 'next', 'unknown']);
    assert.deepEqual(monthCollection(events, '2026-11', '2026-11-03', true).map(e => e.id), ['ongoing']);
    assert.equal(monthCollection(events, null, null, true).length, 4);
    assert.equal(nextPersonalEvent(events, '2026-11-03', e => e.id === 'next' ? 'registered' : null).id, 'next');
    assert.equal(nextPersonalEvent(events, '2026-11-03', () => null), null);
});
test('location search accepts punctuation and accent variants while legacy exact filters remain exact', () => {
    const events = [race('one', '08 NOV 2026', { distrito: 'Albergaria-a-Velha' }), race('two', '08 NOV 2026', { distrito: 'Albergaria a Velha' }), race('other', '08 NOV 2026', { distrito: 'Coimbra' })];
    assert.equal(publishedLocationOptions(events).length, 2);
    assert.deepEqual(filterEvents(events, { selectedLocation: 'albergaria velha' }).map(e => e.id), ['one', 'two']);
    assert.deepEqual(filterEvents(events, { selectedDistrito: 'Albergaria-a-Velha' }).map(e => e.id), ['one']);
    assert.equal(normalizeSearch({ selectedLocation: 'Albergaria a Velha' }).selectedLocation, 'Albergaria a Velha');
    assert.equal(savedSearchMatches({ selectedLocation: 'Coimbra' }, { selectedLocation: 'Leiria' }), false);
    assert.equal(savedSearchMatches({}, { selectedLocation: '' }), true);
});
test('multi-day championships are not stage races and unknown dates are not one-day races', () => {
    const events = [race('stage', '13 a 15 NOV 2026', { title: 'Desafio BTT por etapas' }), race('weekend', '21 a 22 NOV 2026', { title: 'Campeonato Nacional de BTT' }), race('day', '08 NOV 2026'), race('unknown', 'Por confirmar')];
    assert.deepEqual(filterEvents(events, { selectedType: 'Etapas' }).map(e => e.id), ['stage']);
    assert.deepEqual(filterEvents(events, { selectedType: 'Vários Dias' }).map(e => e.id), ['weekend']);
    assert.deepEqual(filterEvents(events, { selectedType: 'Um Dia' }).map(e => e.id), ['day']);
});
test('related events exclude past races, aliases of this race and duplicate aliases', () => {
    const current = race('current', '08 NOV 2026', { _allIds: ['old-source'] });
    const catalogue = [race('past', '18 OUT 2026'), race('old-source', '08 NOV 2026'), race('next', '15 NOV 2026', { _allIds: ['duplicate'] }), race('duplicate', '15 NOV 2026'), race('wrong-discipline', '14 NOV 2026', { tag: 'Gravel', title: 'Gravel' }), race('later', '05 DEZ 2026')];
    assert.deepEqual(upcomingRelatedEvents(current, catalogue, '2026-11-03').map(e => e.id), ['next', 'later']);
});
test('return navigation accepts only calendar pages on this site', () => {
    assert.equal(calendarReturnPath('/minhas-provas?filters=%7B%7D'), '/minhas-provas?filters=%7B%7D');
    for (const path of ['//evil.test/', 'https://evil.test/', 'javascript:alert(1)', '/api/admin', '/admin', null]) assert.equal(calendarReturnPath(path), '/');
});
test('personal removal asks first and never hides an event if Google removal fails', async () => {
    const calls = [];
    const operations = { inCalendar: true, confirm: async () => { calls.push('confirm'); return true; }, removeCalendar: async () => { calls.push('google'); }, removePersonal: async () => { calls.push('personal'); } };
    assert.equal(await removePersonalEvent({ ...operations, confirm: () => false }), false);
    assert.deepEqual(calls, []);
    assert.equal(await removePersonalEvent(operations), true);
    assert.deepEqual(calls, ['confirm', 'google', 'personal']);
    calls.length = 0;
    await assert.rejects(removePersonalEvent({ ...operations, removeCalendar: () => { throw Error('provider failed'); } }), /provider failed/);
    assert.deepEqual(calls, ['confirm']);
    calls.length = 0;
    await removePersonalEvent({ ...operations, inCalendar: false });
    assert.deepEqual(calls, ['confirm', 'personal']);
});

test('all months, explicit months and day drilldown preserve overlapping and same-day races', () => {
    const weekend = race('weekend', '31 JAN 2027 a 1 FEV 2027');
    const monday = race('monday', '1 FEV 2027');
    const march = race('march', '21 MAR 2027');
    const events = [weekend, monday, march];
    assert.deepEqual(calendarResults(events, 'list', '2027-01', null, null), events);
    assert.deepEqual(calendarResults(events, 'list', '2027-02', '2027-02', null), [weekend, monday]);
    assert.deepEqual(calendarResults(events, 'calendar', '2027-02', null, '2027-02-01'), [weekend, monday]);
    assert.deepEqual(calendarResults(events, 'calendar', '2027-03', null, null), [march]);
});

test('published categories combine with race type, format and location and survive sharing', () => {
    const categoryEvidence = { version:1, status:'published', labels:['Sub-23'], source:'FPC',
        checkedAt:'2026-12-01T10:00:00Z', url:'https://www.fpciclismo.pt/prova' };
    const entry = race('one', '1 FEV 2027', {categoryEvidence, ambito:'Regional', distrito:'Braga'});
    const others = [{...entry, categoryEvidence:null}, {...entry, ambito:'Internacional'},
        {...entry, distrito:'Setúbal'}, {...entry, date:'1 FEV 2027 a 2 FEV 2027'}];
    const filters = normalizeSearch({selectedEscaloes:['Sub-23'], includeUnknownCategories:false,
        selectedAmbito:'Regional', selectedType:'Um Dia', selectedLocation:'Braga'});
    assert.deepEqual(filterEvents([entry,...others], filters), [entry]);
    assert.deepEqual(filterEvents(others, {...filters, includeUnknownCategories:true}), [others[0]]);
});
