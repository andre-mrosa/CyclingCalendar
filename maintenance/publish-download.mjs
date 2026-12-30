import {inventorySnapshot} from '../app/lib/admin/inventorySnapshot.js';
import {randomBytes,createHash} from 'node:crypto';
import {publishCatalogue,readCatalogue,revision} from '../app/lib/publicCatalogue.js';

if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REF!=='refs/heads/master'||
    !process.env.SCRAPER_DATABASE_URL)throw Error('Requires production scraper environment');
process.env.POSTGRES_PRISMA_URL=process.env.SCRAPER_DATABASE_URL;
const {prisma,pool}=await import('../app/lib/db.js');
const base='https://www.cyclingcalendar.pt';
try {
    const id='operational-catalogue-v1-pending-refresh';
    if(!await readCatalogue(prisma,'events') || process.env.REBUILD==='true')await publishCatalogue(prisma);
    const token=randomBytes(32).toString('hex');
    const pending=await prisma.systemLog.updateMany({where:{id},data:{
        details:createHash('sha256').update(token).digest('hex'),createdAt:new Date()
    }});
    if(pending.count){
        const result=await fetch(base+'/api/catalogue/publish',{method:'POST',redirect:'error',
            headers:{authorization:'Bearer '+token},signal:AbortSignal.timeout(30000)});
        if(result.status!==204)throw Error('Catalogue refresh HTTP '+result.status);
        const expected=await revision(prisma);
        for(let i=0;i<4;i++){
            const data=await fetch(base+'/catalogo.json',{signal:AbortSignal.timeout(30000)}).then(r=>r.json());
            if(data.revision===expected&&data.events?.length){
                console.log('Catálogo publicado e verificado',data.events.length);
                break;
            }
            if(i===3)throw Error('Published revision not yet visible');
            await new Promise(resolve=>setTimeout(resolve,3000));
        }
    }
    const inventory=await inventorySnapshot(prisma,true);
    console.log('Inventário administrativo atualizado',inventory.total);
}finally{await prisma.$disconnect();await pool.end();}
