// One-use SWR seeds for the initial page, never persisted across sessions.
let bootstrap;
export function seedAccount(userId,data){
    bootstrap=userId&&data?{userId,data:{...data},expires:Date.now()+10000}:null;
}
export function takeInitial(userId,part,season){
    if(!bootstrap||bootstrap.userId!==userId||bootstrap.expires<Date.now())return;
    if(part==='planning'&&bootstrap.data.season!==season)return;
    const result=bootstrap.data[part];
    delete bootstrap.data[part];
    return result;
}
