import {unstable_cache} from 'next/cache';
import {prisma} from './db.js';
import {queryCalendarList} from './calendarListQuery.js';
import {readCatalogue, revision} from './publicCatalogue.js';
import {CALENDAR_SOURCES} from './calendarSources.js';

// Both static resources have the same invalidation tag. A repeatable snapshot
// also covers a manual edit between the GitHub job and the next publication.
const options={tags:['calendar-events'],revalidate:1800};
export const publicVersion=unstable_cache(async()=>prisma.$transaction(async tx=>{
    const [row]=await tx.$queryRaw`
        SELECT GREATEST(
            (SELECT max("createdAt") FROM "SystemLog" WHERE "source"='SCRAPER'
                AND "message" LIKE '%Sincronização global concluída%'),
            (SELECT max("updatedAt") FROM "Event")
        ) AS version`;
    return {version:row.version?.toISOString()||null,revision:await revision(tx)};
},{isolationLevel:'RepeatableRead',maxWait:20000,timeout:15000}),['public-stamp-v1'],options);

export const publicDownload=unstable_cache(async()=>prisma.$transaction(async tx=>{
    const version=await revision(tx);
    const snapshot=await readCatalogue(tx,'events',{version,download:true});
    const events=snapshot?.events ?? await queryCalendarList(tx,[],CALENDAR_SOURCES);
    if (!events.length) throw Error('Empty catalogue');
    return {revision:version,events,...(snapshot?.index && {index:snapshot.index})};
},{isolationLevel:'RepeatableRead',maxWait:20000,timeout:15000}),['download-v2'],options);
