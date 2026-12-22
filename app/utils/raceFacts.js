// Deliberately small numeric contract. No free text, GPX, raw prices or personal data.
export function validDay(day) {
    return typeof day==='string' && /^20\d\d-\d\d-\d\d$/.test(day) &&
        Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0,10)===day;
}
const integer=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max;

export function raceNumbers(input,day) {
    return numericFields(input,day,false);
}

function numericFields(input,day,allowQuote) {
    if(!input||!validDay(day))return null;
    const {routes=[],fees=[]}=input;
    if(!Array.isArray(routes)||routes.length>10||!Array.isArray(fees)||fees.length>12||!(routes.length+fees.length||allowQuote&&input.quote))return null;
    const tracks=[],phases=[];
    for(const route of routes) {
        const {km,gainM}=route||{};
        if(!Number.isFinite(km)||km<=0||km>10000||Number(km.toFixed(2))!==km||
            tracks.some(track=>track.km===km)||gainM!=null&&!integer(gainM,150000))return null;
        const track=gainM==null?{km}:{km,gainM};
        if(['editorial','primary'].includes(input.origin)&&['tt','total','short'].includes(route.kind))track.kind=route.kind;
        tracks.push(track);
    }
    for(const fee of fees) {
        const {from,until,cents}=fee||{};
        if(!validDay(from)||!validDay(until)||from>until||until>day||!integer(cents,1000000)||
            phases.some(p=>from<=p.until&&until>=p.from))return null;
        phases.push({from,until,cents});
    }
    return {routes:tracks.sort((a,b)=>a.km-b.km),fees:phases.sort((a,b)=>a.from.localeCompare(b.from))};
}

export function projectRaceFacts(input,day,sourceUrl,secondUrl=null) {
    if(!sourceUrl||input?.version!==1||input.day!==day||!['organizer','feed','editorial','primary'].includes(input.origin)||
        !validDay(input.validThrough)||input.validThrough>day||
        typeof input.checkedAt!=='string'||!Number.isFinite(Date.parse(input.checkedAt)))return null;
    const data=numericFields(input,day,input.origin==='primary');
    if(!data)return null;
    const facts={version:1,origin:input.origin,day,validThrough:input.validThrough,
        sourceUrl,checkedAt:new Date(input.checkedAt).toISOString(),...data};
    if(['editorial','primary'].includes(input.origin)){
        if(secondUrl)facts.secondUrl=secondUrl;
        if(input.partial===true)facts.partial=true;
        if(input.quote){
            // A published amount with a closing time is not evidence that
            // registrations opened on the day we consulted the regulations.
            const {until,time,cents,fpcCents}=input.quote;
            if(fpcCents!==undefined&&(input.origin!=='primary'||!until||!integer(fpcCents,cents)||fpcCents===0))return null;
            if(input.origin==='primary'&&until===undefined&&time===undefined&&integer(cents,1000000)&&!data.fees.length){
                facts.quote={cents};
                return facts;
            }
            if(data.fees.length||!validDay(until)||until>day||until<facts.checkedAt.slice(0,10)||
                !integer(cents,1000000)||typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return null;
            facts.quote={until,time,cents};
            if(fpcCents!==undefined)facts.quote.fpcCents=fpcCents;
        }
    }
    return facts;
}

export function activeFacts(event,today) {
    const data=event.raceFacts;
    if(!data||!today||!data.validThrough||today>data.validThrough)return null;
    // Feed values need fresh verification. Organizer declarations expire with the edition.
    if(['feed','primary'].includes(data.origin)&&Date.parse(today)-Date.parse(data.checkedAt)>9*86400000)return null;
    const fee=data.fees.find(row=>row.from<=today&&today<=row.until)||
        (data.quote&&today>=data.checkedAt.slice(0,10)&&(!data.quote.until||today<data.quote.until)?data.quote:null);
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
