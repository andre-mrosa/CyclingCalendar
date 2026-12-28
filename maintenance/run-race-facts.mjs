import {readFile,appendFile} from 'node:fs/promises';
import {collectRaceFacts} from './race-sources.mjs';
import {collectPrimaryFacts} from './primary-facts.mjs';

if(!process.env.SCRAPER_DATABASE_URL)throw Error('Missing scraper connection');
process.env.POSTGRES_PRISMA_URL=process.env.SCRAPER_DATABASE_URL;
const {prisma,pool}=await import('../app/lib/db.js');
try{
    const manifest=JSON.parse(await readFile(new URL('./approved-race-sources.json',import.meta.url),'utf8'));
    const stats=await collectRaceFacts(prisma,manifest);
    const primary=await collectPrimaryFacts(prisma);
    if(stats.updated||primary.updated){
        const {publishCatalogue}=await import('../app/lib/publicCatalogue.js');
        await publishCatalogue(prisma);
    }
    const message='## Percursos e tarifas individuais\n\n'+stats.configured+' referências autorizadas · '+
        stats.requested+' pedidos · '+stats.updated+' atualizações · '+stats.skipped+' ignoradas · '+
        stats.failed+' falhas.\n\n'+
        '### Cruzamento com a FPC\n\n'+primary.fpc.rows+' registos futuros (inclui registos da mesma edição) · '+
        primary.fpc.matched+' edições correspondentes · '+primary.fpc.confirmed+' confirmadas nesta execução · '+
        primary.fpc.starts+' partidas confirmadas nesta execução.\n\n'+
        (primary.fpc.conflicts.length?'Rever correspondências de '+primary.fpc.conflicts.join(', ')+'.\n\n':'')+
        '### Verificação de páginas por edição\n\n'+primary.requests+' pedidos com robots.txt · '+primary.confirmed+' confirmadas · '+
        primary.updated+' gravações · '+primary.rejected+' sem confirmação · '+primary.skipped+' ignoradas\n\n'+
        primary.details.map(line=>'- '+line+'\n').join('');
    console.log(message);
    if(process.env.GITHUB_STEP_SUMMARY)await appendFile(process.env.GITHUB_STEP_SUMMARY,message);
    if(primary.rejected)console.warn('::warning::'+primary.rejected+' edições sem confirmação. Consultar o resumo.');
    if(stats.failed||(primary.rejected&&!primary.confirmed&&!primary.recent))process.exitCode=1;
}catch(error){
    console.error('Falha nos dados da prova',error.code||error.name);
    process.exitCode=1;
}finally{
    await prisma.$disconnect();
    await pool.end();
}
