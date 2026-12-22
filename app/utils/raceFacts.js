// Deliberately small numeric contract. No free text, GPX, raw prices or personal data.
export function validDay(day) {
    return typeof day==='string' && /^20\d\d-\d\d-\d\d$/.test(day) &&
        Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0,10)===day;
}
const integer=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max;

export function raceNumbers(input,day) {
    if(!input||!validDay(day))return null;
    const {routes=[],fees=[]}=input;
    if(!Array.isArray(routes)||routes.length>10||!Array.isArray(fees)||fees.length>12||!(routes.length+fees.length))return null;
    const tracks=[],phases=[];
    for(const route of routes) {
        const {km,gainM}=route||{};
        if(!Number.isFinite(km)||km<=0||km>10000||Number(km.toFixed(2))!==km||
            tracks.some(track=>track.km===km)||gainM!=null&&!integer(gainM,150000))return null;
        tracks.push(gainM==null?{km}:{km,gainM});
    }
    for(const fee of fees) {
        const {from,until,cents}=fee||{};
        if(!validDay(from)||!validDay(until)||from>until||until>day||!integer(cents,1000000)||
            phases.some(p=>from<=p.until&&until>=p.from))return null;
        phases.push({from,until,cents});
    }
    return {routes:tracks.sort((a,b)=>a.km-b.km),fees:phases.sort((a,b)=>a.from.localeCompare(b.from))};
}

export function projectRaceFacts(input,day,sourceUrl) {
    if(!sourceUrl||input?.version!==1||input.day!==day||!['organizer','feed','editorial'].includes(input.origin)||
        !validDay(input.validThrough)||input.validThrough>day||
        typeof input.checkedAt!=='string'||!Number.isFinite(Date.parse(input.checkedAt)))return null;
    const data=raceNumbers(input,day);
    if(!data)return null;
    return {version:1,origin:input.origin,day,validThrough:input.validThrough,
        sourceUrl,checkedAt:new Date(input.checkedAt).toISOString(),...data};
}

export function activeFacts(event,today) {
    const data=event.raceFacts;
    if(!data||!today||today>data.validThrough)return null;
    // Feed values need fresh verification. Organizer declarations expire with the edition.
    if(data.origin==='feed'&&Date.parse(today)-Date.parse(data.checkedAt)>9*86400000)return null;
    const fee=data.fees.find(row=>row.from<=today&&today<=row.until);
    // The calendar ticks at midnight in Lisbon. Do not promise a full day
    // of availability where the published deadline cuts that day short.
    const open=(!event.registrationClosesAt||event.registrationClosesAt.slice(0,10)>today||
        event.registrationClosesAt.startsWith(today+'T23:59'))&&
        (!event.registrationOpensAt||event.registrationOpensAt.slice(0,10)<today||
        event.registrationOpensAt.startsWith(today+'T00:00'));
    return {routes:data.routes,fee:open?fee:null};
}

export function matchesRaceLimits(event,limits,today) {
    const {maxKm,maxGain,maxEuro}=limits;
    if(maxKm==null&&maxGain==null&&maxEuro==null)return true;
    const facts=activeFacts(event,today);
    if(!facts||maxEuro!=null&&(!facts.fee||facts.fee.cents>Math.round(maxEuro*100)))return false;
    return maxKm==null&&maxGain==null||facts.routes.some(r=>
        (maxKm==null||r.km<=maxKm)&&(maxGain==null||r.gainM!=null&&r.gainM<=maxGain));
}
