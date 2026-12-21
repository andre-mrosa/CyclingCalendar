import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {getMigrations} from 'better-auth/db/migration';
import {createLogin,DAY,calendarScopes} from '../app/lib/authConfig.js';
import {returnPath} from '../app/lib/loginReturn.js';
import {handleLogin} from '../app/lib/loginRequests.js';
import {publicProfile,accountDirectory} from '../app/lib/accountDirectory.js';
import {inspectAccounts,importAccounts} from '../app/lib/accountMigration.js';

const origin='https://example.test', email='test@example.test';
async function fixture(t){
    const db=new DatabaseSync(':memory:');
    t.after(()=>db.close());
    const env={BETTER_AUTH_SECRET:crypto.randomUUID()+crypto.randomUUID(),GOOGLE_CLIENT_ID:'example',
        GOOGLE_CLIENT_SECRET:'fixture',BETTER_AUTH_URL:origin};
    let sent;
    const instances=new Map();
    function instance(temporary=false, consent=false){
        const key=Number(temporary)+Number(consent)*2;
        if(!instances.has(key))instances.set(key,createLogin(db,env,{temporary,consent,sendCode:({otp})=>{sent=otp;}}));
        return instances.get(key);
    }
    await (await getMigrations(instance().options)).runMigrations();
    const post=(path,body,cookie='',source=origin)=>handleLogin(new Request(origin+'/api/auth/'+path,{
        method:'POST',headers:{'Content-Type':'application/json',origin:source,cookie,'x-forwarded-for':'127.0.0.1'},
        body:JSON.stringify(body)}),instance,env);
    async function signIn(remember){
        assert.equal((await post('email-otp/send-verification-otp',{email})).status,200);
        assert.match(sent,/^\d{6}$/);
        assert.equal(db.prepare('SELECT value FROM CcVerification').get().value.includes(sent+':'),false);
        const result=await post('sign-in/email-otp',{email,otp:sent,remember});
        assert.deepEqual(await result.json(),{success:true});
        const cookie=result.headers.getSetCookie().find(s=>s.includes('cycling.session_token='));
        const hint=result.headers.getSetCookie().find(s=>s.startsWith('cycling_active=1;'));
        assert.doesNotMatch(hint,/HttpOnly|session_token/i);
        assert.equal(/Max-Age=31536000/i.test(hint),remember);
        assert.match(cookie,/HttpOnly/i);
        assert.match(cookie,/; Secure/i);
        assert.equal(/Max-Age=31536000/i.test(cookie),remember);
        if(!remember)assert.doesNotMatch(cookie,/Max-Age|Expires/i);
        return new Headers({cookie:cookie.split(';')[0]});
    }
    return {db,post,signIn,instance,env,login:instance(),code:()=>sent};
}
test('remembered sessions renew on a later visit, not on server reads, and logout revokes the cookie',async t=>{
    const {db,post,login,signIn,code}=await fixture(t);
    const headers=await signIn(true);
    const before=await login.api.getSession({headers});
    assert.match(before.user.id,/^user_[A-Za-z0-9]+$/);
    assert.ok(before.user.emailVerified);
    assert.ok(Math.abs(before.session.expiresAt-Date.now()-365*DAY*1000)<5000);
    assert.equal((await post('sign-in/email-otp',{email,otp:code()})).ok,false);
    db.prepare('UPDATE CcSession SET createdAt=?, updatedAt=?, expiresAt=?').run(
        ...[-2,-2,363].map(n=>new Date(Date.now()+n*DAY*1000).toISOString()));
    const read=await login.api.getSession({headers,query:{disableRefresh:true}});
    assert.ok(read.session.expiresAt-Date.now()<364*DAY*1000);
    const renewed=await login.api.getSession({headers,returnHeaders:true});
    assert.ok(renewed.response.session.expiresAt-Date.now()>364*DAY*1000);
    assert.match(renewed.headers.getSetCookie().join(' '),/Max-Age=31536000/i);
    const logout=await post('sign-out',{},headers.get('cookie'));
    assert.equal(logout.status,200);
    assert.match(logout.headers.getSetCookie().join(' '),/cycling_active=;[^,]*Max-Age=0/i);
    assert.equal(await login.api.getSession({headers}),null);
});
test('temporary cookie is browser-only, has a server deadline, and cannot be reused after revocation',async t=>{
    const {db,login,signIn}=await fixture(t);
    const headers=await signIn(false);
    const {session}=await login.api.getSession({headers,query:{disableRefresh:true}});
    assert.ok(Math.abs(session.expiresAt-Date.now()-DAY*1000)<5000);
    db.prepare('DELETE FROM CcSession WHERE id=?').run(session.id);
    assert.equal(await login.api.getSession({headers}),null);
});
test('Google scopes are opt-in, callback is fixed, and browser cannot access tokens or supply arbitrary redirects',async t=>{
    const {post}=await fixture(t);
    for(const calendar of [true,false]){
        const response=await post('sign-in/social',{calendar,provider:'other',scopes:['unexpected'],path:'//evil.test'});
        const url=new URL((await response.json()).url);
        assert.equal(url.origin,'https://accounts.google.com');
        assert.equal(url.searchParams.get('redirect_uri'),origin+'/api/auth/callback/google');
        const scopes=url.searchParams.get('scope').split(' ');
        assert.ok(!scopes.includes('unexpected'));
        for(const scope of calendarScopes)assert.equal(scopes.includes(scope),calendar);
    }
    for(const path of ['//evil.test','/.//evil.test','/\\evil.test','/api/account/profile','https://evil.test'])assert.equal(returnPath(path,origin),'/');
    assert.equal(returnPath('/favoritos?a=1',origin),'/favoritos?a=1');
    assert.equal((await post('get-access-token',{})).status,404);
    assert.equal((await post('sign-in/social',{},'','https://evil.test')).status,403);
});
test('Google callback updates an imported account and uses actual grants without relying on initial scope',async t=>{
    const {db,post,instance,env,login,signIn}=await fixture(t);
    const headers=await signIn(true);
    const {user}=await login.api.getSession({headers});
    const now=new Date().toISOString();
    db.prepare('INSERT INTO CcAccount (id,userId,providerId,accountId,createdAt,updatedAt) VALUES (?,?,?,?,?,?)')
        .run('imported',user.id,'google','subject',now,now);
    const provider=(await login.$context).socialProviders[0];
    provider.validateAuthorizationCode=async()=>({scopes:calendarScopes,accessToken:'test-access',refreshToken:'test-refresh',accessTokenExpiresAt:new Date(Date.now()+3600000)});
    provider.getUserInfo=async()=>({user:{id:'subject',email,emailVerified:true,name:'Test'},data:{sub:'subject'}});
    const start=await post('sign-in/social',{calendar:true,remember:true,path:'/favoritos'});
    const state=new URL((await start.json()).url).searchParams.get('state');
    const cookie=start.headers.getSetCookie().map(s=>s.split(';')[0]).join('; ');
    const result=await handleLogin(new Request(origin+'/api/auth/callback/google?code=test&state='+encodeURIComponent(state),{headers:{cookie,'x-forwarded-for':'127.0.0.1'}}),instance,env);
    assert.equal(new URL(result.headers.get('location'),origin).pathname,'/favoritos');
    const account=db.prepare('SELECT * FROM CcAccount').get();
    assert.equal(account.userId,user.id);
    assert.equal(account.id,'imported');
    assert.ok(account.calendarGranted);
    assert.notEqual(account.accessToken,'test-access');
    const users=accountDirectory({ccAccount:{findUnique:async()=>account}},()=>login);
    assert.equal((await users.getUserOauthAccessToken(user.id)).data[0].token,'test-access');
    assert.equal((await post('link-social',{})).status,401);
    const link=await post('link-social',{},headers.get('cookie'));
    assert.equal(link.status,200);
    assert.ok(new URL((await link.json()).url).searchParams.get('scope').includes(calendarScopes[0]));
});
test('migration preserves identity and favorites without leaking private data, and rejects repeats and conflicts',async()=>{
    const user={id:'user_one',createdAt:Date.now(),primaryEmailAddressId:'address',emailAddresses:[{id:'address',emailAddress:email,verification:{status:'verified'}}],
        externalAccounts:[{provider:'oauth_google',providerUserId:'subject',emailAddress:email,verification:{status:'verified'}}],
        publicMetadata:{role:'admin'},privateMetadata:{calendarSubscriptionToken:'private'},unsafeMetadata:{favorites:['a'],role:'admin'}};
    const inventory=await inspectAccounts({users:{getUserList:async()=>({data:[user],totalCount:1})}});
    let data;
    const db={$transaction:cb=>cb({ccUser:{count:()=>Number(!!data),create:args=>{data=args.data;}}})};
    await assert.rejects(importAccounts(db,{...inventory,counts:{...inventory.counts,conflict:1}}));
    assert.equal(await importAccounts(db,inventory),1);
    assert.equal(data.id,user.id);
    assert.equal(data.accounts.create.accountId,'subject');
    assert.equal(data.profile.create.privateData.calendarSubscriptionToken,'private');
    const profile=publicProfile({...data,profile:data.profile.create,accounts:[data.accounts.create]});
    assert.equal(profile.calendarConnected,false);
    assert.deepEqual(profile.unsafeMetadata.favorites,['a']);
    assert.doesNotMatch(JSON.stringify(profile),/private|admin|subject/);
    await assert.rejects(importAccounts(db,inventory));
});
