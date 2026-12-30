'use client';
import TripDistance,{TripHint} from './TripDistance';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowUpRight, CalendarDays, Check, ChevronRight, MapPin, X } from 'lucide-react';
import { raceCover } from '../utils/raceCover';
import { eventPath } from '../lib/eventDiscovery';
import { platformEventUrl } from '../lib/publicEvent';
import { formatEventLocation } from '../utils/eventLocation';
import { eventDateDisplay } from '../utils/eventDateDisplay';
import { formatCalendarDateRange, formatEventTitle } from '../utils/calendarPresentation';
import { getEventDiscipline, getRaceTypeFamily, isStageRace } from '../utils/eventClassifier';
import { isCancelled } from '../utils/planning';
import { useTranslation } from '../i18n/useTranslation';
import { eventLabel } from '../i18n/eventLabels';
import { translateAmbito, translateLicenca } from '../i18n/formatters';
import { myEventsText } from '../i18n/myEventsCopy';
import { calendarText } from '../i18n/calendarLayout';
import { raceText } from '../i18n/raceFactsCopy';
import { interfaceText } from '../i18n/interfaceCopy';
import EventTrust from './EventTrust';
import EventParticipation from './EventParticipation';
import GoogleCalendarAction from './GoogleCalendarAction';
import RegistrationBadge from './RegistrationBadge';
import { RaceFacts } from './RaceFacts';
import layout from './calendarLayout.module.css';

export function Sheet({ label, dismiss, children }) {
    const ref = useRef(null);
    useEffect(() => {
        const dialog = ref.current;
        dialog.showModal();
        return () => dialog.close();
    }, []);
    return <dialog ref={ref} className={layout.sheet} aria-label={label}
        onCancel={e => { e.preventDefault(); e.stopPropagation(); dismiss(); }}
        onClick={e => { if (e.target === e.currentTarget) dismiss(); }}>
        {children}
    </dialog>;
}

const locationLabel = formatEventLocation;

function Sport({ event, language }) {
    const discipline = getEventDiscipline(event);
    const label = eventLabel(event, discipline, language);
    return label && <span className={layout.sport} data-sport={getRaceTypeFamily(discipline)}>{label}</span>;
}

function raceDate(event, language, pending) {
    const dates = eventDateDisplay(event);
    const short = (day, field) => new Intl.DateTimeFormat(language, { [field]: 'short', timeZone: 'UTC' })
        .format(new Date(day)).replace(/\.$/, '');
    const month = dates.start || dates.periodStart;
    const label = dates.start ? formatCalendarDateRange(dates.start, dates.end, language)
        : month ? short(month, 'month') + ' ' + dates.year + ' · ' + pending : pending;
    return {
        ...dates, label,
        months: month ? short(month, 'month') + (dates.month.includes('/') ? '/' + short(dates.end, 'month') : '') : '',
        weekday: dates.start && short(dates.start, 'weekday'),
    };
}

export function RaceRow({ event, active, select, collection, comparing, compared, toggleCompare,
    categoryFilter, month, today, rememberReturn, showYear }) {
    const { language, t } = useTranslation();
    const tr = key => myEventsText(language, key);
    const dates = raceDate(event, language, tr('dayPending'));
    const ids = [event.id, ...(event._allIds || [])];
    const marked = collection.isMarked(event.id, 'event', ids);
    const status = collection.statusFor(event);
    const auto = collection.automaticFavorites.some(id => ids.includes(id)) && !collection.manualFavorites.some(id => ids.includes(id));
    const conflict = collection.getDateConflict(event);
    const checked = compared.includes(event.id);
    return <article className={layout.row} data-active={active}>
        <div className={layout.date} title={dates.label}>
            <span className="sr-only">{dates.label}</span>
            <strong aria-hidden="true" data-range={!dates.singleDay}>{dates.singleDay ? dates.day.padStart(2, '0') : dates.day}</strong>
            <b aria-hidden="true">{dates.months}</b>
            <small aria-hidden="true">{dates.weekday}</small>
            {showYear && dates.year && <small>{dates.year}</small>}
        </div>
        <div className={layout.summary}>
            <h3><button type="button" aria-pressed={active} onClick={() => select(event)}>{formatEventTitle(event.title)}</button></h3>
            <div className={layout.meta}>
                <Sport event={event} language={language}/>
                <span><MapPin size={14}/>{locationLabel(event) || t('summary_location_tbd')}</span>
                <TripHint event={event} language={language}/>
                {isStageRace(event) && <span>{interfaceText(language,'stages')}</span>}
            </div>
            {categoryFilter && <EventTrust event={event} compact/>}
            <div className={layout.signals}>
                {!dates.start && <span>{dates.precision === 'month' ? tr('dayPending') : t('planning_date_unconfirmed')}</span>}
                {month && dates.start?.slice(0,7) < month && <span>{tr('continued')}</span>}
                {isCancelled(event) && <strong><AlertTriangle size={13}/>{t('planning_cancelled')}</strong>}
                {marked && <span><Check size={13}/>{tr('google')}</span>}
                {status && <span>{tr(status)}</span>}
                {auto && <span title={tr('autoFavoriteHelp')}>{tr('autoFavorite')}</span>}
                {conflict.hasConflict && <strong title={t('card_conflict_tooltip')}><AlertTriangle size={13}/>
                    {t('card_same_day')}{conflict.conflictingTitle && ' · ' + conflict.conflictingTitle}</strong>}
            </div>
            <RaceFacts event={event} language={language} today={today}/>
        </div>
        <div className={layout.tools}>
            {comparing ? <label><input type="checkbox" aria-label={raceText(language,'compare') + ' · ' + event.title}
                checked={checked} disabled={!checked && compared.length >= 4} onChange={() => toggleCompare(event.id)}/></label>
                : <EventParticipation compact event={event} collection={collection}/>}
            <Link href={eventPath(event)} prefetch={false} onClick={rememberReturn}
                aria-label={calendarText(language, 'details') + ' · ' + event.title}><ChevronRight size={17}/></Link>
        </div>
    </article>;
}

function Cover({ event, language, dismiss, close }) {
    const image = raceCover(event);
    return <div className={layout.cover} data-photo={!!image}
        style={image ? { backgroundImage: 'url(' + image + ')' } : undefined}>
        {!image && <svg viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true">
            {Array.from({ length: 38 }, (_, i) =>
                <path key={i} d={`M-12 ${10+i*4} C120 ${-60+i*7} 166 ${40+i*1.1} 228 ${12+i*1.5} S350 ${-30+i*3} 415 ${-35+i*2.9}`}/>)}
            <circle cx="276" cy="68" r="11" opacity=".23"/><circle cx="276" cy="68" r="4"/>
        </svg>}
        <Sport event={event} language={language}/>
        {dismiss && <button aria-label={close} onClick={dismiss}><X size={20}/></button>}
    </div>;
}

export function RacePreview({ event, collection, today, rememberReturn, dismiss }) {
    const { language, t } = useTranslation();
    const tr = key => calendarText(language, key);
    const source = platformEventUrl(event.link);
    const marked = collection.isMarked(event.id, 'event', event._allIds || []);
    const dates = raceDate(event, language, myEventsText(language, 'dayPending'));
    const scope = event.ambito && !/definir|^outro$/i.test(event.ambito) && translateAmbito(event.ambito, language);
    const license = event.licenca && translateLicenca(event.licenca, language);
    const format = isStageRace(event) ? interfaceText(language, 'stages') : dates.singleDay
        ? t('filter_single_day') : dates.start && interfaceText(language,'multiDay');
    return <article className={layout.preview}>
        <Cover event={event} language={language} dismiss={dismiss} close={t('action_close')}/>
        <div className={layout.info}>
            <h2>{formatEventTitle(event.title)}</h2>
            <div className={layout.meta}>
                <span><CalendarDays size={15}/>{dates.label}</span>
                <span><MapPin size={15}/>{locationLabel(event) || t('summary_location_tbd')}</span>
            </div>
            <TripDistance key={event.id} event={event} language={language}/>
            <div className={layout.profile}>
                <b>{[scope, format, license].filter(Boolean).join(' · ')}</b>
                <EventTrust compact event={event}/>
                {isCancelled(event) ? <strong>{t('planning_cancelled')}</strong>
                    : <RegistrationBadge event={event} collection={collection} isCancelled={false}/>}
            </div>
            <div className={layout.actions}>
                <EventParticipation event={event} collection={collection} saveLabel={tr('save')}/>
                <GoogleCalendarAction event={event} collection={collection} inCalendar={marked} caption={tr(marked ? 'remove' : 'add')}/>
            </div>
            <div className={layout.links}>
                {collection.statusFor(event) && (collection.editParticipation
                    ? <button type="button" onClick={()=>collection.editParticipation(event)}>{myEventsText(language,'editPlan')}</button>
                    : <Link prefetch={false} href={'/minhas-provas?participation='+encodeURIComponent(event.id)}>{myEventsText(language,'editPlan')}</Link>)}
                {source && <a href={source} target="_blank" rel="noopener noreferrer">{tr('source')} <ArrowUpRight size={15}/></a>}
                <Link prefetch={false} href={eventPath(event)} onClick={rememberReturn}>{tr('details')} <ArrowUpRight size={15}/></Link>
            </div>
            <RaceFacts event={event} language={language} today={today} detail/>
        </div>
    </article>;
}
