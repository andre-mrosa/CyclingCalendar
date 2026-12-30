import {eventDateDisplay} from './eventDateDisplay.js';
import {isCancelled} from './planning.js';
import {monthEnd} from './partialDates.js';

const dayMs=86400000;
export const plusDays=(day,count)=>new Date(Date.parse(day)+count*dayMs).toISOString().slice(0,10);
export const gapDays=(end,start)=>(Date.parse(start)-Date.parse(end))/dayMs;
export const activeRace=row=>row.start && !row.cancelled && row.role!=='backup';
export const inMonth=(row,month)=>row.start ? row.start.slice(0,7)<=month && row.end.slice(0,7)>=month : row.key===month;
export function monthSundays(month){
    const first=month+'-01', end=monthEnd(month);
    let sunday=plusDays(first,(7-new Date(first).getUTCDay())%7);
    const list=[];
    while(plusDays(sunday,-1)<=end){list.push(sunday);sunday=plusDays(sunday,7);}
    return list;
}
export const onWeekend=(row,sunday)=>Boolean(row.start && row.start<=sunday && row.end>=plusDays(sunday,-1));

// Keep a weekend together even across a month boundary. A multi-day suggestion
// must fit in full, including the days outside the displayed period.
export function freeDates(catalogue,rows,weekends,today,month,discipline){
    const saved=new Set(rows.flatMap(r=>[r.event.id,...(r.event._allIds||[])]));
    const interests=new Set(rows.filter(r=>!r.cancelled).map(r=>discipline(r.event)).filter(Boolean));
    const occupied=rows.filter(r=>r.start&&!r.cancelled).map(r=>[r.start,r.end]);
    for(const sunday of weekends)occupied.push([plusDays(sunday,-1),sunday]);
    const from=month?month+'-01':today;
    const until=month?monthEnd(month):plusDays(today,41);
    if(until<today)return [];
    const choices=[];
    for(const event of catalogue){
        if(event.sortDate&&String(event.sortDate).slice(0,4)<today.slice(0,4))continue;
        if(saved.has(event.id)||event._allIds?.some(id=>saved.has(id))||isCancelled(event))continue;
        const {start,end}=eventDateDisplay(event);
        if(!start||!end||start<today||start<from||start>until)continue;
        const left=new Date(start).getUTCDay()===0?plusDays(start,-1):start;
        const right=new Date(end).getUTCDay()===6?plusDays(end,1):end;
        if(occupied.some(([a,b])=>left<=b&&right>=a))continue;
        choices.push({event,start,end,left,right,match:interests.has(discipline(event))});
    }
    choices.sort((a,b)=>a.left.localeCompare(b.left)||Number(b.match)-Number(a.match)||a.start.localeCompare(b.start));
    // Keep recurring dates and alternatives available, but don't spend the
    // entire preview on a single series or races covering the same weekend.
    const names=new Set(),first=[],rest=[];
    for(const row of choices){
        const name=row.event.title.trim().toLowerCase().replace(/\s+/g,' ');
        if(first.length>=3||names.has(name)||first.some(r=>r.right>=row.left)){
            rest.push(row);
        }else{
            first.push(row);
            names.add(name);
        }
    }
    return [...first,...rest];
}

export function seasonRows(events,collection) {
    return events.map(event=>{
        const date=eventDateDisplay(event),saved=collection.planFor(event);
        const row={...date,event,role:saved?.role||'undecided',plan:saved?.plan||{},
            status:collection.statusFor(event),cancelled:isCancelled(event)};
        row.blocked=collection.weekends.find(day=>onWeekend(row,day));
        return row;
    }).sort((a,b)=>(a.start||a.periodEnd||'z').localeCompare(b.start||b.periodEnd||'z') ||
        Number(a.role==='backup')-Number(b.role==='backup') || Number(b.role==='goal')-Number(a.role==='goal'));
}

// One entry per overlap pair. A race spanning two days does not create two alerts.
export function overlaps(rows,from,until) {
    const relevant=rows.filter(r=>activeRace(r)&&!r.blocked&&r.start<=until&&r.end>=from);
    const pairs=[];
    for (let i=0;i<relevant.length;i++){
        const a=relevant[i];
        for(let j=i+1;j<relevant.length&&relevant[j].start<=a.end;j++){
            const b=relevant[j];
            pairs.push({kind:'clash',row:a,other:b,day:b.start<from?from:b.start});
        }
    }
    return pairs;
}

export function weekPlan(rows,now){
    const today=now.slice(0,10),until=plusDays(today,6);
    // Once the evening review opens, today's finished events leave the
    // next-event card. A stage race continuing tomorrow stays in the queue.
    if(Number(now.slice(11,13))>=20)rows=rows.filter(r=>r.end!==today);
    const upcoming=rows.filter(r=>activeRace(r)&&r.end>=today&&!r.blocked);
    const tasks=overlaps(rows,today,until);
    for(const row of rows){
        const {event,start,end}=row;
        if(!start||end<today||row.role==='backup')continue;
        if(row.cancelled){
            if(start<=until)tasks.push({kind:'cancelled',row,day:start});
            continue;
        }
        if(row.blocked){
            const sat=plusDays(row.blocked,-1);
            if(sat<=until&&row.blocked>=today)tasks.push({kind:'blocked',row,day:sat});
            continue;
        }
        const close=event.registrationClosesAt;
        if(row.status==='registered'||event.temporalEvidence?.registrationClose?.precision==='month'||
            typeof close!=='string'||!Number.isFinite(Date.parse(close))) continue;
        const day=close.slice(0,10);
        if(day<today||day>until||day>end||new Date(close).toISOString().slice(0,10)!==day)continue;
        if(close.length>10&&Date.parse(close)<Date.parse(now))continue;
        tasks.push({kind:'deadline',row,day});
    }
    const upcomingThisWeek=upcoming.slice(1).filter(r=>r.start<=until && !tasks.some(t=>t.kind==='clash'&&(t.row===r||t.other===r)));
    return {next:upcoming[0],upcomingThisWeek,tasks:tasks.sort((a,b)=>a.day.localeCompare(b.day)),until};
}

export function reviewDue(row,now,daysBack=6){
    if(!activeRace(row)||row.blocked||!['going','registered'].includes(row.status)||
        row.plan.reviewedOn===row.end||row.plan.riddenKm!=null)return false;
    const day=now.slice(0,10);
    return row.end>=plusDays(day,-daysBack)&&row.end<=day&&(row.end<day||Number(now.slice(11,13))>=20);
}

// A manually entered travel total includes fuel. Never count them twice.
export function fuelCents({carKm,consumption,fuelPrice}){
    if(![carKm,consumption,fuelPrice].every(Number.isFinite))return null;
    return Math.round(Math.round(carKm*100)*Math.round(consumption*100)*Math.round(fuelPrice*1000)/1e7);
}
export function eventCents(plan){
    const costs=[plan.paid,plan.travelCost,plan.lodgingCost,plan.otherCost].filter(Number.isFinite).map(n=>Math.round(n*100));
    const fuel=plan.travelCost==null?fuelCents(plan):null;
    if(fuel!==null)costs.push(fuel);
    return costs.length?costs.reduce((sum,c)=>sum+c,0):null;
}
export function seasonSummary(rows,year){
    const list=rows.filter(r=>r.key.startsWith(year));
    let cents=0,withExpenses=0;
    for(const row of list){
        const cost=eventCents(row.plan);
        if(cost!==null){withExpenses++;cents+=cost;}
    }
    return {count:list.length,goals:list.filter(r=>r.role==='goal'&&!r.cancelled).length,withExpenses,cents};
}
