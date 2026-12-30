import {evidenceUrl} from '../lib/publicEvent';
import {Mountain,Route,Ticket,X} from 'lucide-react';
import {activeFacts} from '../utils/raceFacts';
import {raceText} from '../i18n/raceFactsCopy';
import {formatEventLocation} from '../utils/eventLocation';
import {eventDateDisplay} from '../utils/eventDateDisplay';
import {formatCalendarDateRange} from '../utils/calendarPresentation';
import {getEventDiscipline} from '../utils/eventClassifier';
import {eventLabel} from '../i18n/eventLabels';
import styles from './raceFacts.module.css';

const money=(cents,lang)=>new Intl.NumberFormat(lang==='pt'?'pt-PT':lang,{style:'currency',currency:'EUR',minimumFractionDigits:cents%100?2:0,maximumFractionDigits:2}).format(cents/100);
const date=(day,lang)=>new Intl.DateTimeFormat(lang,{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(day));
export function RaceFacts({event,today,language,detail=false}){
    const data=activeFacts(event,today);
    if(!data)return null;
    const {routes,fee}=data,source=event.raceFacts;
    const next=source.fees.find(row=>row.from>today&&row.from<=source.validThrough&&
        (!event.registrationClosesAt||row.from<=event.registrationClosesAt.slice(0,10)));
    const changesSoon=fee&&next&&fee.cents!==next.cents&&Date.parse(next.from)-Date.parse(today)<=7*86400000;
    if(!routes.length&&!fee&&!(detail&&next))return null;
    const tr=key=>raceText(language,key);
    const values=<div className={styles.values}>
        {routes.map(({km,gainM,kind})=><span key={km}><Route size={14} aria-hidden="true"/>{kind&&tr(kind)+' · '}{km.toLocaleString(language)} km
            {gainM!=null&&<><Mountain size={14} aria-hidden="true"/>{gainM.toLocaleString(language)} m D+</>}</span>)}
        {fee&&<span className={styles.fee}>
            <span><Ticket size={14} aria-hidden="true"/>{tr(fee.fpcCents?'standard':source.quote?'published':'from')} {money(fee.cents,language)}</span>
            {fee.fpcCents!=null&&<span>· {tr('fpc')} {money(fee.fpcCents,language)}</span>}
            {detail&&fee.until&&<span>{tr('until')} {date(fee.until,language)}{fee.time&&' · '+fee.time+' (Lisboa)'}</span>}
        </span>}
    </div>;
    if(!detail)return <>{values}{changesSoon&&<small className={styles.notice}>{tr('next')} · {date(next.from,language)} · {money(next.cents,language)}</small>}</>;
    return <section className={styles.panel}>
        <h2>{tr('heading')}</h2>{values}
        {source.partial&&<p>{tr('partial')}</p>}
        {next&&<p>{tr('next')} · {date(next.from,language)} · {money(next.cents,language)}</p>}
        {(fee||next)&&<p>{tr('confirm')}</p>}
        <div className={styles.sources}>
            {[source.sourceUrl,source.secondUrl].map(evidenceUrl).filter(Boolean).map(href=>{
                const {hostname,pathname}=new URL(href);
                const label=hostname==='bikeservice.pt'&&pathname.includes('/regulamento-')?tr('rules'):
                    hostname==='bikeservice.pt'&&pathname.includes('/inicial-')?tr('overview'):hostname;
                return <a key={href} href={href} rel="noreferrer" target="_blank">{label} ↗</a>;
            })}
        </div>
        <small>{tr('checked')} {date(source.checkedAt,language)}</small>
    </section>;
}

export function RaceLimits({limits,onChange,language,events,today}){
    const coverage={maxKm:0,maxGain:0,maxEuro:0};
    for(const event of events){
        const facts=activeFacts(event,today);
        if(facts?.routes.length)coverage.maxKm++;
        if(facts?.routes.some(r=>r.gainM!=null))coverage.maxGain++;
        if(facts?.fee)coverage.maxEuro++;
    }
    return <fieldset className={styles.limits}>
        {['maxKm','maxGain','maxEuro'].map(key=><label key={key}>{raceText(language,key)}
            <input type="number" min="0" disabled={!coverage[key]&&limits[key]==null}
                placeholder={!coverage[key]?raceText(language,'unconfirmed'):undefined}
                max={key==='maxGain'?150000:10000} step={key==='maxGain'?1:0.01}
                value={limits[key]??''} onChange={e=>onChange({...limits,[key]:e.target.value===''?undefined:Math.min(Number(e.target.max),Math.max(0,e.target.valueAsNumber))})}/>
        </label>)}
        <small>{raceText(language,'known')}</small>
    </fieldset>;
}

export function Comparison({events,language,today,remove}){
    const tr=key=>raceText(language,key);
    const fees=events.map(event=>activeFacts(event,today)?.fee).filter(Boolean);
    return <section className={styles.panel} aria-label={tr('compare')}>
        <p>{tr('pick')}</p>
        <div className={styles.compare}>{events.map(event=>{
            const dates=eventDateDisplay(event),data=activeFacts(event,today);
            return <article key={event.id}>
                <button onClick={()=>remove(event.id)} aria-label={tr('remove')+' '+event.title}><X size={15}/></button>
                <strong>{event.title}</strong>
                <p>{dates.start?formatCalendarDateRange(dates.start,dates.end,language):event.date}</p>
                <p>{eventLabel(event,getEventDiscipline(event),language)} · {formatEventLocation(event)}</p>
                <RaceFacts event={event} language={language} today={today}/>
                {!data?.routes.length&&<p>{tr('routes')} · {tr('unconfirmed')}</p>}
                {!data?.fee&&<p>{tr('price')} · {tr('unconfirmed')}</p>}
            </article>;
        })}</div>
        {!!fees.length&&<strong>{tr(fees.some(f=>f.fpcCents)?'standardTotal':'minimum')} · {money(fees.reduce((sum,f)=>sum+f.cents,0),language)} ({fees.length}/{events.length})</strong>}
    </section>;
}
