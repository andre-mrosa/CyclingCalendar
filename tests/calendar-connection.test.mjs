import test from 'node:test';
import assert from 'node:assert/strict';
import {publicProfile} from '../app/lib/accountDirectory.js';
import {calendarConnection,calendarKey} from '../app/utils/calendarConnection.js';
import {fixtureModule} from './fixtureModule.mjs';

test('profile only exposes connection status and keeps Google credentials private',()=>{
    const row={id:'user_one',accounts:[{calendarGranted:true,accessToken:'secret',refreshToken:'private'}]};
    assert.equal(publicProfile(row).calendarConnected,true);
    assert.doesNotMatch(JSON.stringify(publicProfile(row)),/accounts|secret|private/);
    assert.equal(publicProfile({...row,accounts:[]}).calendarConnected,false);
    assert.equal(publicProfile({...row,accounts:[{calendarGranted:false}]}).calendarConnected,false);
});
test('connection state respects the current account, revoked grants and temporary errors',()=>{
    const profile={calendarConnected:true};
    assert.equal(calendarKey(null),null);
    assert.notDeepEqual(calendarKey('one'),calendarKey('two'));
    assert.equal(calendarConnection(null),null);
    assert.equal(calendarConnection({calendarConnected:false},{signedIn:true}),'calendar');
    assert.equal(calendarConnection(profile),'connected');
    assert.equal(calendarConnection(profile,{signedIn:true}),'connected');
    assert.equal(calendarConnection(profile,{signedIn:false}),'reconnect');
    assert.equal(calendarConnection(profile,{signedIn:true},{reconnect:true}),'reconnect');
    assert.equal(calendarConnection(profile,null,Error('timeout')),'checkCalendar');
});
test('calendar errors distinguish rejected credentials from quota and network failures',async t=>{
    const route=await fixtureModule('../app/api/calendar/events/route.js',{
        '@/app/utils/calendarEntries':{calendarEntry:()=>null},
        '@/app/lib/sessionServer':{auth:async()=>({userId:'user_one'}),
            directory:async()=>({users:{getUserOauthAccessToken:async()=>({data:[{token:'mock'}]})}})},
        'next/server':{NextResponse:Response},
    });
    let outcome;
    t.mock.method(globalThis,'fetch',async url=>url.endsWith('calendarList')?Response.json({items:[]}):outcome);
    for(const [status,reason,reconnect] of [[401,'authError',true],[403,'insufficientPermissions',true],
        [403,'rateLimitExceeded',false],[503,'backendError',false]]){
        outcome=Response.json({error:{errors:[{reason}]}},{status});
        const r=await route.GET();
        assert.equal((await r.json()).error,reconnect?'GOOGLE_CALENDAR_RECONNECT':'GOOGLE_CALENDAR_UNAVAILABLE');
    }
});
