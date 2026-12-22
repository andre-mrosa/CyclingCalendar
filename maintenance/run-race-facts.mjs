import {readFile,appendFile} from 'node:fs/promises';
import {collectRaceFacts} from './race-sources.mjs';
import {publishReviewedRoutes} from './reviewed-routes.mjs';

if(!process.env.SCRAPER_DATABASE_URL)throw Error('Missing scraper connection');
process.env.POSTGRES_PRISMA_URL=process.env.SCRAPER_DATABASE_URL;
const {prisma,pool}=await import('../app/lib/db.js');
try{
    const manifest=JSON.parse(await readFile(new URL('./approved-race-sources.json',import.meta.url),'utf8'));
    const stats=await collectRaceFacts(prisma,manifest);
    const verified=await publishReviewedRoutes(prisma);
    if(stats.updated||verified){
        const {publishCatalogue}=await import('../app/lib/publicCatalogue.js');
        await publishCatalogue(prisma);
    }
    const rows=await prisma.event.count({where:{raceFacts:{not:(await import('@prisma/client')).Prisma.DbNull}}});
    const message='## Percursos e tarifas individuais\n\n'+stats.configured+' referências autorizadas · '+
        stats.requested+' pedidos · '+stats.updated+' atualizações · '+stats.skipped+' ignoradas · '+
        stats.failed+' falhas · '+verified+' novas verificações editoriais · '+rows+' registos com dados na base.\n';
    console.log(message);
    if(process.env.GITHUB_STEP_SUMMARY)await appendFile(process.env.GITHUB_STEP_SUMMARY,message);
    if(stats.failed)process.exitCode=1;
}catch(error){
    console.error('Falha nos dados da prova',error.code||error.name);
    process.exitCode=1;
}finally{
    await prisma.$disconnect();
    await pool.end();
}
