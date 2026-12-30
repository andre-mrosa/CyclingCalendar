import {favoriteEditionSettings} from './favoriteEditionSettings.js';

export async function participationData(db,userId,season){
    const [states,blocks]=await Promise.all([
        db.eventParticipation.findMany({where:{userId},select:{
            eventId:true,status:true,role:true,updatedAt:true,plan:season
        },take:500,orderBy:{updatedAt:'desc'}}),
        season?db.seasonWeekend.findMany({where:{userId},select:{sunday:true}}):[]
    ]);
    return {states,...(season?{weekends:blocks.map(b=>b.sunday)}:{})};
}

export async function editionData(db,user,getEvents){
    const row=await db.favoriteEditionPreference.findUnique({where:{userId:user.id}});
    // Most accounts have never followed an edition. Avoid reading the archive for them.
    const events=row?.follow||row?.state?.addedIds?.length?await getEvents():[];
    return favoriteEditionSettings(row,events,user);
}

export async function initialAccount(db,user,mode,getEvents){
    if(mode!=='season'&&mode!=='list')return;
    const season=mode==='season';
    // Leave individual failures to the original SWR endpoints. They should
    // never turn a valid session into a signed-out view.
    const [planning,editions]=await Promise.allSettled([
        participationData(db,user.id,season),editionData(db,user,getEvents)
    ]);
    return {season,planning:planning.value,editions:editions.value};
}
