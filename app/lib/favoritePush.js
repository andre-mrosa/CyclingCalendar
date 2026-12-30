import { createHash } from 'node:crypto';
import { planEditionNotifications, safeFavoriteIds } from '../utils/favoriteEditions.js';
import {reviewDue,seasonRows,plusDays} from '../utils/season.js';
import {eventDateDisplay} from '../utils/eventDateDisplay.js';
import { eventPath } from './eventDiscovery.js';

export const pushAvailable = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.CRON_SECRET);
export const pushId = endpoint => createHash('sha256').update(endpoint).digest('hex');
export function validPushSubscription(subscription) {
    try {
        const url = new URL(subscription.endpoint);
        // These are browser push services, never arbitrary user-supplied servers.
        if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash ||
            subscription.endpoint.length > 2048 || !(
                url.hostname === 'fcm.googleapis.com' ||
                url.hostname === 'updates.push.services.mozilla.com' ||
                /^(?:[a-z0-9-]+\.)*push\.apple\.com$/.test(url.hostname) ||
                /^[a-z0-9-]+\.notify\.windows\.com$/.test(url.hostname))) return false;
        const { p256dh, auth } = subscription.keys;
        return /^[A-Za-z0-9_-]+={0,2}$/.test(p256dh) && /^[A-Za-z0-9_-]+={0,2}$/.test(auth) &&
            Buffer.from(p256dh, 'base64url').length === 65 && Buffer.from(p256dh, 'base64url')[0] === 4 &&
            Buffer.from(auth, 'base64url').length === 16;
    } catch { return false; }
}

// Evening reminders use the same device permissions and lock as the existing
// digest. Their dates use Lisbon time, matching the calendar and planner.
export function ridePushDue(row,now){
    const {day,hour}=pushClock(now,'Europe/Lisbon');
    return !!row?.enabled&&row.state?.postRide===true&&hour>=20&&row.state.lastRideDay!==day;
}
const rideCopy={
    pt:'Como correu a prova? Se quiseres, regista as despesas.',
    en:'How did your event go? You can now log your expenses.',
    es:'¿Cómo fue la prueba? Si quieres, registra los gastos.',
    fr:'Comment s’est passée ton épreuve ? Tu peux noter tes frais.'
};

export async function processRidePush({db,row,events,send,now=new Date()}){
    if(!ridePushDue(row,now))return 'waiting';
    const {day}=pushClock(now,'Europe/Lisbon');
    const leaseUntil=new Date(now.getTime()+600000);
    const device=db.favoritePushSubscription;
    const claim=await device.updateMany({where:{id:row.id,userId:row.userId,enabled:true,
        OR:[{leaseUntil:null},{leaseUntil:{lt:now}}]},data:{leaseUntil}});
    if(!claim.count)return 'busy';
    try{
        const current=await device.findUnique({where:{id:row.id}});
        if(!ridePushDue(current,now)||current.userId!==row.userId)return 'waiting';
        const userId=row.userId;
        const finished=events.filter(e=>eventDateDisplay(e).end===day);
        const ids=finished.flatMap(e=>[e.id,...(e._allIds||[])]);
        const saved=ids.length?await db.eventParticipation.findMany({
            where:{userId,eventId:{in:ids}},select:{eventId:true,status:true,role:true,plan:true},orderBy:{updatedAt:'desc'}
        }):[];
        let sent=false;
        if(saved.length){
            const weekends=await db.seasonWeekend.findMany({where:{userId,sunday:{gte:plusDays(day,-31),lte:plusDays(day,1)}},select:{sunday:true}});
            const find=e=>saved.find(s=>s.eventId===e.id||e._allIds?.includes(s.eventId));
            const rows=seasonRows(finished,{weekends:weekends.map(b=>b.sunday),statusFor:e=>find(e)?.status,planFor:find});
            if(rows.some(r=>reviewDue(r,day+'T20:00:00',0))){
                try{
                    await send({endpoint:current.endpoint,keys:{p256dh:current.p256dh,auth:current.auth}},{
                        title:'Cycling Calendar',body:rideCopy[current.language]||rideCopy.pt,
                        url:'/favoritos?plan=week',tag:'ride-review-'+day
                    });
                    sent=true;
                }catch(error){
                    if(![404,410].includes(error.statusCode))throw error;
                    await device.deleteMany({where:{id:row.id,userId}});
                    return 'expired';
                }
            }
        }
        await device.update({where:{id:row.id},data:{state:{...current.state,lastRideDay:day}}});
        return sent?'sent':'unchanged';
    }finally{
        await device.updateMany({where:{id:row.id,leaseUntil},data:{leaseUntil:null,checkedAt:now}});
    }
}
export function validPushSchedule(hour, timeZone) {
    if (!Number.isInteger(hour) || hour < 0 || hour > 23 || typeof timeZone !== 'string' || timeZone.length > 80) return false;
    try { new Intl.DateTimeFormat('en', { timeZone }).format(); return true; } catch { return false; }
}
export function pushClock(now, timeZone) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', hourCycle:'h23' }).formatToParts(now);
    const value = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return { day: `${value.year}-${value.month}-${value.day}`, hour: Number(value.hour) };
}
export function pushDue(row, now) {
    const clock = pushClock(now, row.timeZone);
    return row.enabled && clock.hour >= row.hour && row.lastDeliveryDay !== clock.day;
}
// Select due devices in PostgreSQL. Recheck each lease and local day before sending.
export function pushWindow(zones, now) {
    let wait = 60;
    const OR = zones.map(({timeZone}) => {
        const { day, hour } = pushClock(now,timeZone);
        const minute = Number(new Intl.DateTimeFormat('en-GB',{timeZone,minute:'2-digit'}).format(now));
        wait = Math.min(wait, 60 - minute);
        return { timeZone, hour:{lte:hour}, OR:[{lastDeliveryDay:null},{lastDeliveryDay:{not:day}}] };
    });
    const lisbon=pushClock(now,'Europe/Lisbon');
    if(zones.length&&lisbon.hour>=20)OR.push({AND:[
        {state:{path:['postRide'],equals:true}},
        {state:{path:['lastRideDay'],not:lisbon.day}}
    ]});
    const wake = new Date(now);
    wake.setUTCMinutes(wake.getUTCMinutes()+wait,0,0);
    return { where:{enabled:true,OR}, nextAt:wake.toISOString() };
}
export function editionPushMessage(notices, language, tag) {
    const labels = {
        pt: ['Novas edições dos favoritos', 'Há novas edições de provas nos teus favoritos.'],
        en: ['New editions of your favorites', 'New editions of your favorite events are available.'],
        es: ['Nuevas ediciones de tus favoritos', 'Hay nuevas ediciones de tus pruebas favoritas.'],
        fr: ['Nouvelles éditions de vos favoris', 'De nouvelles éditions de vos épreuves favorites sont disponibles.'],
    }[language] || ['Novas edições dos favoritos', 'Há novas edições de provas nos teus favoritos.'];
    // Keep the public race IDs out of HTTP requests. Oversized digests open
    // the complete automatic-edition list instead of dropping a partial batch.
    const ids = new URLSearchParams(notices.map(({ event }) => ['id', event.id])).toString();
    const editionList = '/favoritos?plan=editions' + (ids.length <= 1800 ? '#' + ids : '');
    return { title: labels[0], editionList, body: notices.length === 1 ? notices[0].event.title.slice(0, 150) : labels[1],
        url: notices.length === 1 ? eventPath(notices[0].event) : '/favoritos?plan=editions', tag };
}

// A separate cursor per device keeps email delivery and other devices independent.
export async function processFavoritePush({ db, users, events, row, send, now = new Date() }) {
    if (!pushDue(row, now)) return 'waiting';
    const leaseUntil = new Date(now.getTime() + 10 * 60000);
    const claim = await db.favoritePushSubscription.updateMany({ where: { id: row.id, enabled: true,
        OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] }, data: { leaseUntil } });
    if (!claim.count) return 'busy';
    try {
        row = await db.favoritePushSubscription.findUnique({ where: { id: row.id } });
        if (!row || !pushDue(row, now)) return 'waiting';
        const preferences = await db.favoriteEditionPreference.findUnique({ where: { userId: row.userId } });
        let user;
        try { user = await users.getUser(row.userId); }
        catch (error) {
            if (error.status === 404) {
                await db.favoritePushSubscription.deleteMany({ where: { userId: row.userId } });
                return 'deleted';
            }
            throw error;
        }
        const manual = safeFavoriteIds(user.unsafeMetadata?.favorites);
        const excluded = safeFavoriteIds(user.unsafeMetadata?.favoriteEditionExclusions);
        const day = pushClock(now, row.timeZone).day;
        const plan = planEditionNotifications(events, manual, excluded, row.state);
        if (preferences?.follow && plan.notices.length) {
            const message = editionPushMessage(plan.notices, row.language, 'favorite-editions-' + day);
            try { await send({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }, message); }
            catch (error) {
                if ([404, 410].includes(error.statusCode)) {
                    await db.favoritePushSubscription.deleteMany({ where: { id: row.id } });
                    return 'expired';
                }
                throw error;
            }
        }
        await db.favoritePushSubscription.update({ where: { id: row.id }, data: {
            state: {...(preferences?.follow && plan.notices.length ? plan.sentState : plan.state),
                ...(row.state?.postRide!==undefined?{postRide:row.state.postRide,lastRideDay:row.state.lastRideDay||''}:{})}, lastDeliveryDay: day } });
        return preferences?.follow && plan.notices.length ? 'sent' : 'unchanged';
    } finally {
        await db.favoritePushSubscription.updateMany({ where: { id: row.id, leaseUntil }, data: { leaseUntil: null, checkedAt: now } });
    }
}
