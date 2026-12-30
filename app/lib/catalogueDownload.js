import {unstable_cache} from 'next/cache';
import {prisma} from './db.js';
import {catalogueList, revision} from './publicCatalogue.js';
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
    const events=await catalogueList(tx,[],CALENDAR_SOURCES);
    if (!events.length) throw Error('Empty catalogue');
    return {revision:await revision(tx),events};
},{isolationLevel:'RepeatableRead',maxWait:20000,timeout:15000}),['download-v1'],options);
