import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { gzipSync, gunzipSync } from 'node:zlib';
import { SITE_URL, eventPageStructuredData } from '../app/lib/seo.js';
import { eventPath } from '../app/lib/eventDiscovery.js';
import { mergeEvents } from '../app/utils/mergeEvents.js';
import { activeFacts } from '../app/utils/raceFacts.js';
import { lisbonWallClock } from '../app/utils/planning.js';
import { eventDateDisplay } from '../app/utils/eventDateDisplay.js';
import { editionReference } from '../app/lib/editionReferences.js';

const stateId = 'operational-indexnow-v1';
const publicKey = '27074e9dde924f3b85b451df2d027267';
const keyPath = '/' + publicKey + '.txt';
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('base64url');
const safePath = path => /^\/provas\/[a-z0-9-]+~[A-Za-z0-9_-]+$/.test(path);

// Hash only the public fields that affect the page. A new fetch timestamp
// alone is not a content change. Store no personal or unpublished data.
export function indexSnapshot(rows, today, editions = mergeEvents(rows)) {
    const records = new Map(rows.map(row => [row.id,row]));
    return new Map(editions.map(event => {
        const { title,date,sortDate,distrito,regiao,tag,ambito,licenca,escaloes,source,link,
            registrationOpensAt,registrationClosesAt } = event;
        const fields = [title,date,sortDate,distrito,regiao,tag,ambito,licenca,escaloes,source,link,
            registrationOpensAt,registrationClosesAt,activeFacts(event,today)];
        // Keep the existing hashes of pages without structured event data.
        // The detail page uses the primary source's venue, never a sibling's.
        const ref = editionReference(records.get(event.id));
        if (ref) fields.push(ref);
        const entity = eventPageStructuredData(records.get(event.id)).mainEntity;
        if (entity) fields.push(entity);
        return [eventPath(event),digest(fields)];
    }));
}

export function venueCoverage(rows, today, editions = mergeEvents(rows)) {
    const records = new Map(rows.map(row => [row.id,row]));
    const counters = () => ({total:0, marked:0, withStreet:0, missingDay:0, missingPlace:0, other:0, fpc:0, references:0, checkedLinks:0});
    const all = counters(), upcoming = counters();
    for (const edition of editions) {
        const row = records.get(edition.id);
        const dates = eventDateDisplay(edition);
        const entity = eventPageStructuredData(row).mainEntity;
        const future = (dates.end || dates.periodEnd) >= today;
        for (const counts of future ? [all, upcoming] : [all]) {
            counts.total++;
            if(edition.source?.split(/,\s*/).includes('FPC'))counts.fpc++;
            if(editionReference(row)){
                counts.references++;
                if(row.reviewedReference)counts.checkedLinks++;
            }
            if (entity) {
                counts.marked++;
                if (entity.location.address.streetAddress) counts.withStreet++;
            } else if (!row.date || !eventDateDisplay(row).start) counts.missingDay++;
            else if (!row.distrito) counts.missingPlace++;
            else counts.other++;
        }
    }
    return {all,upcoming};
}

export async function notifyIndexNow(db, rows, { send = fetch, today = lisbonWallClock().slice(0,10) } = {}) {
    const editions = mergeEvents(rows);
    const current = indexSnapshot(rows,today,editions);
    if (!current.size) throw Error('Empty catalogue');
    const saved = await db.systemLog.findUnique({where:{id:stateId},select:{details:true}});
    const previous = saved && new Map(JSON.parse(gunzipSync(Buffer.from(saved.details,'base64'),
        {maxOutputLength:8*1024*1024}).toString()));
    const changes = new Set();
    if (previous) {
        for (const [path,hash] of current) if (previous.get(path)!==hash) changes.add(path);
        for (const path of previous.keys()) if (!current.has(path)) changes.add(path);
        if (!changes.size) return { submitted:0, events:current.size };
    } else {
        // Bootstrap with selected pages changed in this release, never the entire archive.
        for (const event of rows) {
            const path = eventPath(event);
            if (current.has(path) && (eventPageStructuredData(event).mainEntity ||
                /^fpc-(?:4ª-resistência-btt-sanguedo-18-FEV-2024|iv-passeio-de-cicloturismo-freguesia-d’assunção-27-ABR-2025)$/.test(event.id))) changes.add(path);
        }
        for (const region of ['oeste','algarve']) changes.add(eventPath({
            id:'cabreira-sao-silvestre-do-'+region+'-2026',title:'sao-silvestre-do-'+region
        }));
    }
    if (![...changes].every(safePath)) throw Error('Invalid public path');
    const urlList = ['/', '/calendarios', ...changes].map(path=>SITE_URL+path);
    if (urlList.length>10000) throw Error('IndexNow batch limit exceeded');
    const key = (await readFile(new URL('../public'+keyPath,import.meta.url),'utf8')).trim();
    if (key!==publicKey) throw Error('Missing IndexNow verification');
    const response = await send('https://api.indexnow.org/indexnow',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
        headers:{'Content-Type':'application/json; charset=utf-8'},
        body:JSON.stringify({host:new URL(SITE_URL).hostname,key,keyLocation:SITE_URL+keyPath,urlList})
    });
    if (![200,202].includes(response.status)) throw Error('IndexNow HTTP '+response.status);
    // Persist only after acceptance so a failure retries on the next scheduled run.
    const record = { level:'INFO',source:'SYSTEM',message:'IndexNow public URL fingerprints',
        details:gzipSync(JSON.stringify([...current])).toString('base64'), createdAt:new Date() };
    await db.systemLog.upsert({where:{id:stateId},create:{id:stateId,...record},update:record});
    return { submitted:urlList.length, status:response.status, events:current.size };
}
