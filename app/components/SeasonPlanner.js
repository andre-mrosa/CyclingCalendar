'use client';
import TripDistance,{TripHint} from './TripDistance';
import {useState,useEffect,useMemo} from 'react';
import Link from 'next/link';
import {ArrowRight,CalendarDays,Flag,List,Clock,Columns2,Ban,Check,X,ChevronRight,MapPin,AlertTriangle,BookmarkPlus} from 'lucide-react';
import {useTranslation} from '../i18n/useTranslation';
import {seasonText} from '../i18n/seasonCopy';
import {myEventsText} from '../i18n/myEventsCopy';
import {calendarText} from '../i18n/calendarLayout';
import {eventLabel} from '../i18n/eventLabels';
import {getEventDiscipline} from '../utils/eventClassifier';
import {formatEventLocation} from '../utils/eventLocation';
import {formatCalendarDateRange,formatEventTitle} from '../utils/calendarPresentation';
import {eventDateDisplay} from '../utils/eventDateDisplay';
import {raceCover} from '../utils/raceCover';
import {lisbonWallClock} from '../utils/planning';
import {freeDates} from '../utils/season';
import {eventCents,fuelCents,reviewDue,activeRace,seasonRows,weekPlan,seasonSummary,gapDays,overlaps,monthSundays,inMonth,plusDays} from '../utils/season';
import {roles,fields,amounts,cleanPlan} from '../utils/participationPlan';
import {activeFacts} from '../utils/raceFacts';
import {eventPath} from '../lib/eventDiscovery';
import {writeStored} from '../hooks/useBrowserState';
import {Sheet} from './RaceBrowser';
import CalendarLoading from './CalendarLoading';
import GoogleCalendarAction from './GoogleCalendarAction';
import styles from './season.module.css';

const tabs={week:CalendarDays,season:Flag,list:List};
const payload=row=>({eventId:row.event.id,aliases:row.event._allIds||[],status:row.status});
const title=row=>formatEventTitle(row.event.title);
const monthKey=(year,n)=>year+'-'+String(n).padStart(2,'0');
const money=(n,language)=>new Intl.NumberFormat(language,{style:'currency',currency:'EUR'}).format(n);
const fmt=(day,language,options={day:'numeric',month:'short'})=>new Intl.DateTimeFormat(language,{timeZone:'UTC',...options}).format(new Date(day+'T12:00:00Z'));
const nameOfMonth=(month,lang,width='long')=>{
    const value=fmt(month+'-01',lang,{month:width}).replace(/\.$/,'');
    return value.charAt(0).toUpperCase()+value.slice(1);
};
const place=(row,lang)=>[formatEventLocation(row.event),eventLabel(row.event,getEventDiscipline(row.event),lang)].filter(Boolean).join(' · ');
const detailDate=(row,lang)=>row.start?formatCalendarDateRange(row.start,row.end,lang):
    row.periodStart?nameOfMonth(row.key,lang)+' '+row.year+' · '+myEventsText(lang,'dayPending'):seasonText(lang,'noDate');

function Action({icon:Icon,name,detail,onClick,warn,disabled,children}){
    return <button type="button" className={styles.row} onClick={onClick} disabled={disabled}>
        <span className={styles.mark} data-warn={warn}><Icon size={19} aria-hidden="true"/></span>
        <span className={styles.body}><strong>{name}</strong>{detail&&<small>{detail}</small>}</span>
        {children}<ChevronRight size={17} aria-hidden="true"/>
    </button>;
}

function ParticipationForm({row,collection,save,busy,today,lang,tr,my,review}){
    const [draft,setDraft]=useState(row.plan);
    const fuel=fuelCents(draft),total=eventCents(draft);
    function onInput(e){
        const {name,value,valueAsNumber}=e.target;
        if(Object.hasOwn(amounts,name))setDraft(old=>({...old,[name]:value===''||!Number.isFinite(valueAsNumber)?undefined:valueAsNumber}));
    }
    const routes=activeFacts(row.event,today)?.routes||[];
    const [km,setKm]=useState(row.plan.km??'');
    const [gain,setGain]=useState(row.plan.gain??'');
    const marked=collection.isMarked(row.event.id,'event',row.event._allIds||[]);
    function submit(e){
        e.preventDefault();
        const form=new FormData(e.currentTarget),plan={};
        for(const key of Object.keys(fields))plan[key]=form.get(key)||'';
        for(const key of Object.keys(amounts))if(form.has(key)&&form.get(key)!=='')plan[key]=Number(form.get(key));
        if(row.plan.riddenKm!=null&&!form.has('riddenKm'))plan.riddenKm=row.plan.riddenKm;
        if(review)plan.reviewedOn=row.end;
        else if(row.plan.reviewedOn)plan.reviewedOn=row.plan.reviewedOn;
        save({...payload(row),status:form.get('status'),role:form.get('role'),plan:cleanPlan(plan)});
    }
    function number(key,props={defaultValue:row.plan[key]??''}){
        return <label>{tr(key)}<input name={key} type="number" step={key==='gain'?1:key==='fuelPrice'?0.001:0.01} inputMode={key==='gain'?'numeric':'decimal'} min="0" max={amounts[key]} {...props}/></label>;
    }
    const input=key=><label>{tr(key)}<input name={key} defaultValue={row.plan[key]||''} maxLength={fields[key]}/></label>;
    return <>
        <div className={styles.identity}>
            <strong>{title(row)}</strong>
            <small>{detailDate(row,lang)}{place(row,lang)&&' · '+place(row,lang)}</small>
            <div className={styles.between}>
                <Link prefetch={false} href={eventPath(row.event)} onClick={()=>writeStored('cycling_calendar_return',location.pathname+location.search)}>{calendarText(lang,'details')} ↗</Link>
                {!row.cancelled&&row.start&&<GoogleCalendarAction event={row.event} collection={collection} inCalendar={marked} caption={calendarText(lang,marked?'remove':'add')}/>}
            </div>
        </div>
        <TripDistance event={row.event} language={lang}/>
        <form className={styles.form} onSubmit={submit} onInput={onInput} autoComplete="off">
            <div className={styles.fields}>
                <label>{tr('role')}<select name="role" defaultValue={row.role}>
                    {roles.map(v=><option key={v} value={v}>{tr(v)}</option>)}
                </select></label>
                <label>{my('status')}<select name="status" defaultValue={row.status}>
                    {['interested','going','registered'].map(v=><option key={v} value={v}>{my(v)}</option>)}
                </select></label>
            </div>
            {input('route')}
            {routes.length>0&&<div className={styles.choices}>{routes.map(r=><button type="button" key={r.km} onClick={()=>{setKm(r.km);setGain(r.gainM??'');}}>{r.km} km{r.gainM!=null?' · '+r.gainM+' m D+':''}</button>)}</div>}
            <div className={styles.fields}>
                {number('km',{value:km,onChange:e=>setKm(e.target.value)})}
                {number('gain',{value:gain,onChange:e=>setGain(e.target.value)})}
            </div>
            {number('paid')}
            <details open={Boolean(review||row.plan.carKm!=null||row.plan.consumption!=null||row.plan.fuelPrice!=null||row.plan.otherCost!=null||row.plan.notes||row.plan.lodging||row.plan.travel||row.plan.lodgingCost!=null||row.plan.travelCost!=null)}>
                <summary>{tr('extra')}</summary>
                <div className={styles.fields}>{input('travel')}{number('travelCost')}{input('lodging')}{number('lodgingCost')}</div>
                <details open={Boolean(row.plan.carKm!=null||row.plan.consumption!=null||row.plan.fuelPrice!=null)}>
                    <summary>{tr('estimate')}</summary>
                    <small>{tr('fuelRule')}</small>
                    <div className={styles.fields}>{number('carKm')}{number('consumption')}{number('fuelPrice')}
                        {fuel!=null&&draft.travelCost==null&&<small>{tr('fuel')} · {money(fuel/100,lang)}</small>}</div>
                </details>
                {number('otherCost')}
                <label>{tr('notes')}<textarea name="notes" defaultValue={row.plan.notes||''} rows={3} maxLength={fields.notes}/></label>
            </details>
            {total!==null&&<div className={styles.between}><small>{tr('total')}</small><strong>{fuel!=null&&draft.travelCost==null?'≈ ':''}{money(total/100,lang)}</strong></div>}
            <small>{tr(collection.isSignedIn?'account':'guest')}</small>
            <button type="submit" className={styles.primary} disabled={busy||!collection.canEdit}>{tr('save')}</button>
        </form>
    </>;
}

function FreeDates({catalogue,rows,collection,today,month,lang,tr}){
    const [expanded,setExpanded]=useState(false);
    const [pending,setPending]=useState(null);
    const [notice,setNotice]=useState('');
    const suggestions=useMemo(()=>freeDates(catalogue,rows,collection.weekends,today,month,getEventDiscipline),
        [catalogue,rows,collection.weekends,today,month]);
    async function add(event){
        if(pending)return;
        setPending(event.id);
        try{await collection.setStatus(event,'interested');setNotice(formatEventTitle(event.title)+' · '+myEventsText(lang,'interested'));}
        catch{setNotice(tr('failed'));}
        finally{setPending(null);}
    }
    if(!suggestions.length&&!notice)return null;
    return <section className={styles.suggestions}>
        <div className={styles.between}><h2>{tr('freeDates')}</h2><small>{month?nameOfMonth(month,lang):tr('sixWeeks')}</small></div>
        {notice&&<small role="status">{notice}</small>}
        {!!suggestions.length&&<div className={styles.box}>
            {suggestions.slice(0,expanded?suggestions.length:3).map(row=><div key={row.event.id} className={styles.row}>
                <Link prefetch={false} href={eventPath(row.event)} className={styles.body}
                    onClick={()=>writeStored('cycling_calendar_return',location.pathname+location.search)}>
                    <time dateTime={row.start}>{detailDate(row,lang)}</time>
                    <strong>{title(row)}</strong>
                    <small>{place(row,lang)}</small>
                    <TripHint event={row.event} language={lang}/>
                </Link>
                <button type="button" className={styles.addSuggestion} disabled={!!pending||!collection.canEdit}
                    title={tr('suggestSave')} aria-label={tr('suggestSave')+' '+title(row)} onClick={()=>add(row.event)}>
                    {pending===row.event.id?'…':<><BookmarkPlus size={19} aria-hidden="true"/><span>{tr('suggestSave')}</span></>}
                </button>
            </div>)}
        </div>}
        {suggestions.length>3&&<button type="button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
            {expanded?tr('showLess'):tr('more')+' (+'+(suggestions.length-3)+')'}
        </button>}
    </section>;
}

function EditionInbox({catalogue,ids,digest,lang,tr,error,retry}){
    const {t}=useTranslation();
    const requested=new Set(ids);
    const found=new Set();
    const matches=catalogue.filter(event=>{
        const keys=[event.id,...(event._allIds||[])].filter(id=>requested.has(id));
        if(!keys.length||keys.every(id=>found.has(id)))return false;
        keys.forEach(id=>found.add(id));
        return true;
    }).map(event=>({event,...eventDateDisplay(event)}))
      .sort((a,b)=>(a.start||a.periodStart||'z').localeCompare(b.start||b.periodStart||'z'));
    const missing=digest&&found.size<requested.size;
    return <section className={styles.suggestions+' '+styles.inbox} aria-label={tr('editions')}>
        {(error||missing)&&<div className={styles.between} role="status">
            <p>{error?myEventsText(lang,'loadError'):tr('missingEdition')}</p>
            <button type="button" onClick={retry}>{t('btn_try_again')}</button>
        </div>}
        {matches.length>0?<div className={styles.box}>{matches.map(row=>
            <Link key={row.event.id} prefetch={false} href={eventPath(row.event)} className={styles.row}
                onClick={()=>writeStored('cycling_calendar_return',location.pathname+'?plan=editions'+(digest?location.hash:''))}>
                <span className={styles.body}>
                    <time dateTime={row.start||undefined}>{detailDate(row,lang)}</time>
                    <strong>{title(row)}</strong>
                    <small>{place(row,lang)}</small>
                </span>
                <ChevronRight size={18} aria-hidden="true"/>
            </Link>
        )}</div>:!missing&&!error&&<p className={styles.empty}>{tr('noEditions')}</p>}
    </section>;
}

export default function SeasonPlanner({events,catalogue=[],editionIds=[],collection,today,view,setView,nextLink,editId,setEditId,loading,error,offline,retry}){
    const {language:lang,t}=useTranslation();
    const tr=(key,n)=>seasonText(lang,key,n),my=key=>myEventsText(lang,key);
    const [selected,setSelected]=useState('');
    const [dialog,setDialog]=useState(null);
    const [busy,setBusy]=useState(false);
    const [message,setMessage]=useState('');
    const [failed,setFailed]=useState(false);
    const [expanded,setExpanded]=useState(false);
    const [clock,setClock]=useState('');
    useEffect(()=>{
        const update=()=>setClock(lisbonWallClock());
        update();
        const timer=setInterval(update,60000);
        window.addEventListener('focus',update);
        return ()=>{clearInterval(timer);window.removeEventListener('focus',update);};
    },[]);
    const rows=useMemo(()=>seasonRows(events,collection),[events,collection]);
    const automatic = new Set(collection.automaticFavorites);
    const editionCount = rows.filter(({event})=>automatic.has(event.id)||event._allIds?.some(id=>automatic.has(id))).length;
    const now=clock.startsWith(today)?clock:today+'T00:00:00.000Z';
    const {next,tasks,until,upcomingThisWeek}=useMemo(()=>weekPlan(rows,now),[rows,now]);
    const first=rows.find(r=>(r.end||r.periodEnd)>=today&&!r.cancelled&&r.role!=='backup')||rows.find(r=>(r.end||r.periodEnd)>=today);
    const month=selected||(!first&&rows.some(r=>r.year)?rows.filter(r=>r.year).at(-1).key:first&&first.key>today.slice(0,7)?first.key:today.slice(0,7));
    const year=month.slice(0,4);
    const years=[...new Set([today.slice(0,4),String(Number(today.slice(0,4))+1),year,
        ...rows.flatMap(r=>[r.year,r.end?.slice(0,4)]).filter(Boolean).map(String),...collection.weekends.map(d=>d.slice(0,4))])].sort();
    const summary=seasonSummary(rows,year);
    const reviews=rows.filter(row=>reviewDue(row,now));
    function totals(period,label){
        const {count,cents,withExpenses}=seasonSummary(rows,period);
        const estimate=rows.some(r=>r.key.startsWith(period)&&r.plan.travelCost==null&&fuelCents(r.plan)!==null);
        return <div className={styles.between}>
            <span>{label}{withExpenses>0&&<small> · {withExpenses}/{count}</small>}</span>
            <strong>{withExpenses?(estimate?'≈ ':'')+money(cents/100,lang):'—'}</strong>
        </div>;
    }
    const monthly=rows.filter(r=>inMonth(r,month));
    const unknown=rows.filter(r=>r.key==='unknown');
    const active=monthly.filter(r=>activeRace(r)&&!r.blocked).at(-1);
    const following=active&&rows.find(r=>activeRace(r)&&!r.blocked&&r.start>active.end);
    const gap=following&&gapDays(active.end,following.start);
    const clashes=overlaps(monthly,month+'-01',month+'-31');
    const editRow=editId&&rows.find(r=>r.event.id===editId||r.event._allIds?.includes(editId));
    const blockedDays=collection.weekends.filter(d=>d.startsWith(month)||plusDays(d,-1).startsWith(month));
    const modalTitle=editRow?tr('edit'):dialog?.kind==='clash'?tr('clash'):tr('weekends');
    const open=row=>{setMessage('');setFailed(false);setEditId(row.event.id);};
    const show=item=>{setMessage('');setFailed(false);setDialog(item);};
    const close=()=>{setDialog(null);setEditId(null);setFailed(false);};
    async function save(change,keepOpen=false){
        if(busy||!collection.canEdit)return;
        setBusy(true);setFailed(false);
        try{
            await collection.savePlan(change);
            if(editRow?.year&&change.plan?.reviewedOn)setSelected(editRow.key);
            if(!keepOpen){close();setMessage(tr('done'));}
        }catch{setFailed(true);}
        finally{setBusy(false);}
    }
    function choose(row,other){
        save({choices:[{...payload(row),role:'goal'},{...payload(other),role:'backup'}]});
    }
    function tile(row){
        const sameMonth = row.end?.slice(0,7)===row.key;
        const day = row.start ? row.start.slice(8)+(sameMonth && row.end>row.start ? '–'+row.end.slice(8) : '') : '—';
        return <button type="button" key={row.event.id} className={styles.row} onClick={()=>open(row)}>
            <span className={styles.stamp}><b>{day}</b>{row.year?nameOfMonth(row.key,lang,'short'):''}</span>
            <span className={styles.body}><strong>{title(row)}</strong>
                <small>{[!row.start?my('dayPending'):!row.singleDay&&!sameMonth?detailDate(row,lang):'',formatEventLocation(row.event),my(row.status)].filter(Boolean).join(' · ')}</small>
                <TripHint event={row.event} language={lang}/>
                {(row.plan.route||row.plan.km!=null||row.plan.gain!=null)&&<small>{[row.plan.route,row.plan.km!=null&&row.plan.km+' km',row.plan.gain!=null&&row.plan.gain+' m D+'].filter(Boolean).join(' · ')}</small>}
            </span>
            <span className={styles.kind}>{row.cancelled?t('planning_cancelled'):row.blocked?tr('busy'):<><i data-role={row.role}/>{tr(row.role)}</>}</span>
            <ChevronRight size={16} aria-hidden="true"/>
        </button>;
    }
    function task(item){
        const {row,other,day,kind}=item;
        const key=row.event.id+kind+(other?.event.id||'');
        const icons={clash:Columns2,deadline:Clock,blocked:Ban,cancelled:AlertTriangle};
        const date=fmt(day,lang);
        return <Action key={key} icon={icons[kind]} warn={kind==='deadline'||kind==='cancelled'}
            name={(kind==='cancelled'?t('planning_cancelled'):tr(kind))+(kind==='deadline'?' '+date:'')}
            detail={kind==='clash'?[title(row),title(other),date].join(' · '):[title(row),detailDate(row,lang)].join(' · ')}
            onClick={()=>kind==='clash'?show(item):kind==='blocked'?show({kind,month:row.blocked.slice(0,7)}):open(row)}>
            {kind==='clash'&&<span className={styles.choose}>{tr('choose')}</span>}
        </Action>;
    }
    const interval=next?gapDays(today,next.start):0;
    const cover=next&&raceCover(next.event);
    const ready=!loading&&!collection.planError;
    return <div className={styles.planner}>
        <header className={styles.header}>
            <div className={styles.titleLine}><h1>{view==='editions'?tr('editions'):my('title')}</h1>{nextLink}
                {view==='week'&&editionCount>0&&<button type="button" className={styles.editionLink} onClick={()=>setView('editions')}>{tr('editions')} ({editionCount}) <ChevronRight size={15}/></button>}
            </div>
            <div className={styles.switcher} role="group" aria-label={my('title')}>
                {Object.entries(tabs).map(([v,Icon])=><button key={v} type="button" aria-pressed={view===v} onClick={()=>{setMessage('');setView(v);}}><Icon size={16}/>{tr(v)}</button>)}
            </div>
        </header>
        <div role="status" className={styles.message}>{message}</div>
        {view==='editions'&&(loading?<CalendarLoading/>:<EditionInbox {...{catalogue,lang,tr,retry,error}} ids={editionIds.length?editionIds:collection.automaticFavorites} digest={editionIds.length>0}/>)}
        {view!=='list'&&view!=='editions'&&(loading?<CalendarLoading/>:collection.planError||error&&!rows.length?
            <div className={styles.empty} role="alert">{my('loadError')} <button type="button" onClick={()=>{collection.refreshPersonal();retry();}}>{t('btn_try_again')}</button></div>:
            <>
            {offline&&<p>{t('offline_mode_banner')}</p>}
            {(collection.error||error)&&<p role="alert">{my('loadError')} <button type="button" onClick={()=>{if(collection.error)collection.refreshCalendar();if(error)retry();}}>{t('btn_try_again')}</button></p>}
            <div className={styles.columns}>
            <div className={styles.schedule}>
            {!rows.length&&<div className={styles.empty}><p>{my('empty')}</p><Link className={styles.primary} href="/">{t('page_favorites_explore_btn')}</Link></div>}
            {view==='week'&&rows.length>0&&<>
                {reviews.map(row=><div key={row.event.id} className={styles.review}>
                    <h2>{tr('review')}</h2>
                    <strong>{title(row)}</strong>
                    <small>{tr('reviewHelp')}</small>
                    <div className={styles.between}>
                        <button type="button" onClick={()=>open(row)}>{tr('edit')} <ArrowRight size={16}/></button>
                        <button type="button" disabled={busy||!collection.canEdit} onClick={()=>save({...payload(row),plan:{...row.plan,reviewedOn:row.end}})}>{tr('skip')}</button>
                    </div>
                </div>)}
                {failed&&!editRow&&!dialog&&<p role="alert">{tr('failed')}</p>}
                {next?<button type="button" className={styles.hero} onClick={()=>open(next)} style={cover?{'--cover':'url('+cover+')'}:undefined}>
                    <span><small><Flag size={15}/>{interval<0?tr('ongoing'):tr('next')+' · '+(interval===0?tr('today'):interval===1?tr('tomorrow'):tr('days',interval))}</small>
                    <strong>{title(next)}</strong>
                    <span><MapPin size={15}/>{[place(next,lang),detailDate(next,lang)].filter(Boolean).join(' · ')}</span>
                    {(next.plan.km!=null||next.plan.gain!=null)&&<span>{[next.plan.km!=null&&next.plan.km+' km',next.plan.gain!=null&&next.plan.gain+' m D+'].filter(Boolean).join(' · ')}</span>}</span>
                    <ArrowRight size={21} aria-hidden="true"/>
                </button>:<p className={styles.empty}>{tr('noNext')}</p>}
                {(tasks.length>0||upcomingThisWeek.length>0)&&<>
                    <div className={styles.between}><h2>{tr('weekTitle')}</h2><small>{formatCalendarDateRange(today,until,lang)}</small></div>
                    <div className={styles.box}>{tasks.slice(0,expanded?tasks.length:3).map(task)}{upcomingThisWeek.map(tile)}</div>
                    {!expanded&&tasks.length>3&&<button type="button" onClick={()=>setExpanded(true)}>{tr('more')} (+{tasks.length-3})</button>}
                </>}
            </>}
            {view==='season'&&<>
                <div className={styles.between}>
                    <h2>{tr('season')} <select aria-label={tr('season')} value={year} onChange={e=>setSelected(e.target.value+month.slice(4))}>
                        {years.map(y=><option key={y}>{y}</option>)}
                    </select></h2>
                    <small>{summary.count} {t(summary.count===1?'filter_counter_event':'filter_counter_events')} · {tr('goals')} {summary.goals}</small>
                </div>
                <div className={styles.months}>
                    {Array.from({length:12},(_,i)=>{
                        const key=monthKey(year,i+1);
                        const list=rows.filter(r=>inMonth(r,key)&&!r.cancelled);
                        return <button type="button" key={key} aria-label={nameOfMonth(key,lang)+' · '+list.length+' '+t(list.length===1?'filter_counter_event':'filter_counter_events')} aria-pressed={key===month} onClick={()=>setSelected(key)}>
                            {nameOfMonth(key,lang,'short')}
                            <span>{list.slice(0,3).map(r=><i key={r.event.id} data-role={r.role}/>)}{list.length>3&&'+'+(list.length-3)}</span>
                        </button>;
                    })}
                </div>
                <div className={styles.legend}>{['goal','prep','backup','undecided'].map(r=><span key={r}><i data-role={r}/>{tr(r)}</span>)}</div>
                <div className={styles.between}>
                    <h2>{nameOfMonth(month,lang)}</h2>
                    <button type="button" onClick={()=>show({kind:'blocked',month})}><Ban size={15}/>{tr('manage')}{blockedDays.length>0&&' ('+blockedDays.length+')'}</button>
                </div>
                <div className={styles.box}>{monthly.length?monthly.map(tile):<p className={styles.blank}>{tr('empty')}</p>}</div>
                {clashes.length>0&&<div className={styles.box}>{clashes.map(task)}</div>}
                {gap>0&&<p className={styles.gap}>{tr(gap===1?'oneDay':'gap',gap)} · {title(following)}</p>}
                {unknown.length>0&&<><h2>{tr('noDate')}</h2><div className={styles.box}>{unknown.map(tile)}</div></>}
                {summary.withExpenses>0&&<section className={styles.totals}>
                    <h2>{tr('costs')}</h2>
                    {totals(month,nameOfMonth(month,lang))}
                    {totals(year,year)}
                    <small>{tr('byStart')}{rows.some(r=>r.key.startsWith(year)&&r.plan.travelCost==null&&fuelCents(r.plan)!==null)&&' ≈ '+tr('fuel')}</small>
                </section>}
            </>}
            </div>
            {view!=='list'&&!error&&!collection.error&&!offline&&<FreeDates key={view==='season'?month:view}
                month={view==='season'?month:null} {...{catalogue,rows,collection,today,lang,tr}}/>}
            </div>
            </>)}
        {ready&&(editRow||dialog)&&<Sheet label={modalTitle} dismiss={()=>{if(!busy)close();}}>
            <div className={styles.dialog}>
                <div className={styles.between}><h2>{modalTitle}</h2><button type="button" aria-label={t('action_close')} disabled={busy} onClick={close}><X size={20}/></button></div>
                {editRow?<ParticipationForm key={editRow.event.id} {...{row:editRow,collection,save,busy,today,lang,tr,my,review:reviews.includes(editRow)}}/>:
                    dialog.kind==='clash'?<>
                        <p>{tr('chooseHelp')}</p>
                        {[dialog.row,dialog.other].map((r,i)=><Action key={r.event.id} icon={Flag} name={title(r)} detail={[detailDate(r,lang),place(r,lang)].filter(Boolean).join(' · ')}
                            disabled={busy||!collection.canEdit} onClick={()=>choose(r,i?dialog.row:dialog.other)}/>)}
                    </>:<>
                        <p>{nameOfMonth(dialog.month,lang)} {dialog.month.slice(0,4)} · {tr('blockNote')}</p>
                        {monthSundays(dialog.month).map(sunday=>{
                            const held=collection.weekends.includes(sunday);
                            return <Action key={sunday} icon={held?Ban:Check} warn={held}
                                name={formatCalendarDateRange(plusDays(sunday,-1),sunday,lang)} detail={tr(held?'busy':'free')}
                                disabled={busy||!collection.canEdit} onClick={()=>save({sunday,blocked:!held},true)}/>;
                        })}
                        <small>{tr(collection.isSignedIn?'account':'guest')}</small>
                    </>}
                {failed&&<p role="alert">{tr('failed')}</p>}
            </div>
        </Sheet>}
    </div>;
}
