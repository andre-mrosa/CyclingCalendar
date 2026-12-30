import {buildEventInventory,PUBLISHED_EVENTS_WHERE} from './eventInventory.js';
import {revision} from '../publicCatalogue.js';
import {lisbonWallClock} from '../../utils/planning.js';

const id='operational-catalogue-v1-admin-inventory';
async function calculate(tx){
    const groups = await tx.event.groupBy({ by: ['source', 'sortDate','date'], _count: { _all: true } });
    const inventory = buildEventInventory(groups);
    const [withRegistration, withLocation, withLink, withTranslations] = await Promise.all([
        tx.event.count({ where: { ...PUBLISHED_EVENTS_WHERE, registrationClosesAt: { not: null } } }),
        tx.event.count({ where: { AND: [PUBLISHED_EVENTS_WHERE, { details: { not: null } }, { NOT: { details: '' } }] } }),
        tx.event.count({ where: { AND: [PUBLISHED_EVENTS_WHERE, { link: { not: null } }, { NOT: { link: '' } }] } }),
        tx.event.count({ where: { ...PUBLISHED_EVENTS_WHERE, translations: { some: {} } } }),
    ]);
    inventory.withRegistration = withRegistration;
    inventory.withLocation = withLocation;
    inventory.withLink = withLink;
    inventory.withTranslations = withTranslations;
    return inventory;
}
export async function inventorySnapshot(db,publish=false){
    return db.$transaction(async tx=>{
        const message='inventory-v1:'+lisbonWallClock().slice(0,10)+':'+await revision(tx);
        if(!publish){
            const row=await tx.systemLog.findUnique({where:{id},select:{message:true,details:true}});
            if(row?.message===message){
                try{
                    const cached=JSON.parse(row.details);
                    if(Array.isArray(cached?.sources)&&Array.isArray(cached.byYear))return cached;
                }catch{/* Compute on demand if the snapshot is incomplete. */}
            }
        }
        const data=await calculate(tx);
        if(publish){
            const row={message,details:JSON.stringify(data),source:'SYSTEM',level:'INFO',createdAt:new Date()};
            await tx.systemLog.upsert({where:{id},create:{...row,id},update:row});
        }
        return data;
    },{isolationLevel:'RepeatableRead',maxWait:20000,timeout:15000});
}
