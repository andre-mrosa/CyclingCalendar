"use client";
import {RaceLimits,Comparison} from './RaceFacts';
import {raceText} from '../i18n/raceFactsCopy';
import { calendarText } from '../i18n/calendarLayout';
import { RaceRow, RacePreview, Sheet } from './RaceBrowser';
import layout from './calendarLayout.module.css';
import Link from 'next/link';
import { eventPath } from '../lib/eventDiscovery';
import { CALENDAR_SOURCES, normalizeCalendarSources, selectCalendarSources } from '../lib/calendarSources';
import { formatEventLocation, cleanLocation } from '../utils/eventLocation';
import { useClientReady, useOnline, useStoredString, writeStored } from '../hooks/useBrowserState';
import { useToday } from '../hooks/useToday';
import { FavoriteChanges, FavoriteSubscription } from './FavoritePlanning';
import { onWeekend } from '../utils/season';
import { eventDateDisplay } from "../utils/eventDateDisplay";
import { useState, useEffect, useRef, useMemo } from 'react';
import { useSettingsStore } from '../store/useSettingsStore';
import useSWR from 'swr';
import { AlertTriangle, ArrowRight, Info, Calendar, CalendarClock, Search, X, ChevronLeft, ChevronRight, List, HelpCircle, SlidersHorizontal, CalendarCheck, WifiOff, Download, Globe, Columns2, Bike, Trophy, Users, Mountain, MapPin, ChevronDown } from 'lucide-react';
import { useMyEvents } from '../hooks/useMyEvents';
import { myEventsText } from '../i18n/myEventsCopy';
import { interfaceText } from '../i18n/interfaceCopy';
import { calendarResults, nextPersonalEvent, publishedLocationOptions } from '../utils/calendarInterface';
import CalendarLoading from './CalendarLoading';
import { saveOfflineCatalogue } from '../utils/offlineSnapshot';
import {calendarMilestones,filterCalendarMilestones,milestoneText,milestoneLabel,milestoneCount} from '../utils/calendarMilestones';
import {catalogue,publicRows} from '../utils/browserCatalogue';
import { fetchJsonDeadline } from '../utils/fetchJsonDeadline';
import { personalCalendarMonth, matchesPersonalFilter } from '../utils/personalCollection';
import FavoriteEditionControls from './FavoriteEditionControls';
import { filterEvents } from '../utils/filterEvents';
import { experienceText } from '../i18n/experienceCopy';
import { calendarEditions, rememberEditions } from '../utils/editionIndex';
import { chooseCalendarEvents, toCalendarListEvent, sortCalendarEvents, filterCalendarByDate } from '../utils/calendarList';
import { exportEventsToICS } from '../utils/exportCalendar';
import SavedSearches from './SavedSearches';
import SearchSuggestions from './SearchSuggestions';
import FavoriteChangeControls from './FavoriteChangeControls';
import RegistrationReminderSettings from './RegistrationReminderSettings';
import {trustText} from '../i18n/trustCopy';
import {SPECIFIC_CATEGORIES} from '../utils/categoryEvidence';
import { decodeSearch, normalizeSearch, searchUrl } from '../utils/savedSearches';
import { platformEventUrl } from '../lib/publicEvent';
import EscalaoAssistant from './EscalaoAssistant';
import { trackEvent } from './AnalyticsTracker';
import { useTranslation } from '../i18n/useTranslation';
import { translateEscalao, translateAmbito, translateLicenca, translateTag, MONTH_FULL } from '../i18n/formatters';
import { getEventRaceTypes, getRaceTypeFamily } from '../utils/eventClassifier';
import MonthCalendar from './MonthCalendar';
import { shiftMonth, formatEventTitle } from '../utils/calendarPresentation';
import AgendaOverview from './AgendaOverview';
import styles from './site.module.css';
import { matchesPeriod } from '../utils/planning';

const fetcher = async (url) => {
    const {response,data}=await fetchJsonDeadline(url);
    if (!response.ok || !data?.success) {
        const requestError = new Error('EVENTS_UNAVAILABLE');
        requestError.status = response.status;
        requestError.code = data?.code || 'EVENTS_UNAVAILABLE';
        throw requestError;
    }
    if (!Array.isArray(data.events)) throw new Error('EVENTS_UNAVAILABLE');
    return data.events.map(toCalendarListEvent).filter(Boolean);
};
const EMPTY_EVENTS = [];

function FilterGroup({ icon: Icon, label, values, children }) {
    const active = values.filter(Boolean);
    return <details name="calendar-options" className={layout.group}>
        <summary>
            <Icon size={18} aria-hidden="true"/>
            <span>{label}</span>
            {active.length > 0 && <small title={active.join(' · ')}>
                {active[0]}{active.length > 1 && ' +' + (active.length - 1)}
            </small>}
            <ChevronDown size={16} aria-hidden="true"/>
        </summary>
        <div className={layout.groupBody}>{children}</div>
    </details>;
}

const quickTags = ['BTT', 'Estrada', 'Gravel', 'Granfondo', 'BTT Enduro', 'Passeio / Lazer'];
const formatMonthHeading = (year, monthIdx, lang) => {
    const localeMap = { pt: 'pt-PT', en: 'en-US', es: 'es-ES', fr: 'fr-FR' };
    const locale = localeMap[lang] || 'pt-PT';
    try {
        const d = new Date(year, monthIdx, 1);
        const name = d.toLocaleDateString(locale, { month: 'long' });
        return name.charAt(0).toUpperCase() + name.slice(1);
    } catch {
        const fallback = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
        return fallback[monthIdx] || '';
    }
};

export default function CalendarView({
    pageTitle = "Calendário de ciclismo",
    forceAmbito = null,
    forceLicenca = null,
    forceEscalao = null,
    personal = false,
    Planner = null,
    filterByFavorites = false,
    filterByAgenda = false,
    filterLeisure = false,
    activeFilters = ['search', 'year', 'month', 'escalao', 'ambito', 'licenca', 'regiao'],
    applyDefaultRegiao = false,
    initialEvents = null,
    initialIndex = null,
    archiveYears = null,
    hero = false,
    defaultPastEventsFilter = 'futuros',
    defaultYears = null,
    pageIntro = null
}) {
    const { t, language } = useTranslation();
    const trPersonal = key => myEventsText(language, key);
    const ui = key => interfaceText(language, key);
    const [participationFilter, setParticipationFilter] = useState('all');
    const [selectedLocation, setSelectedLocation] = useState('');
    const [personalFilter, setPersonalFilter] = useState('all');
    const [planView,setPlanView]=useState('week');
    const [editionIds,setEditionIds]=useState([]);
    const [editId,setEditId]=useState(null);
    const {
        defaultEscalao,
        defaultRegiao,
        selectedSources
    } = useSettingsStore();
    const [searchSources, setSearchSources] = useState(null);
    const [urlReady, setUrlReady] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [viewMode, setViewMode] = useState('list');
    const [selectedMonth, setSelectedMonth] = useState(null); // formato 'YYYY-MM'
    const [selectedDay, setSelectedDay] = useState(null); // formato 'YYYY-MM-DD'
    const [showEscalaoHelp, setShowEscalaoHelp] = useState(false);
    const [selectedEscaloes, setSelectedEscaloes] = useState(forceEscalao ? [forceEscalao] : []);
    const [includeUnknownCategories,setIncludeUnknownCategories]=useState(true);
    const [selectedAmbito, setSelectedAmbito] = useState(forceAmbito || 'Todos');
    const [selectedLicenca, setSelectedLicenca] = useState(forceLicenca || 'Todas');
    const [selectedRegiao, setSelectedRegiao] = useState('Todas');
    const [selectedDistrito, setSelectedDistrito] = useState('Todos');
    const today = useToday();
    const [limits,setLimits]=useState({});
    const [comparing,setComparing]=useState(false);
    const [compared,setCompared]=useState([]);
    const removeCompared=id=>setCompared(current=>current.filter(key=>key!==id));
    const currentYear = Number(today.slice(0, 4)) || new Date().getFullYear();
    const [explicitYears, setSelectedYears] = useState(null);
    const [monthFrom, setMonthFrom] = useState(1);
    const [monthTo, setMonthTo] = useState(12);
    const [selectedTags, setSelectedTags] = useState([]);
    const [showFilters, setShowFilters] = useState(false);
    const [quickPeriod, setQuickPeriod] = useState('');
    const [selectedType, setSelectedType] = useState('Todos');
    const [pastEventsFilter, setPastEventsFilter] = useState(defaultPastEventsFilter);
    const [pagination, setPagination] = useState({ key: null, count: 100 });
    const setSelectedEvent = event => {
        const url = platformEventUrl(event?.link) || (event?.id && eventPath(event));
        if (url) window.open(url, '_blank', 'noopener,noreferrer');
    };
    const isOffline = !useOnline();
    // Reset editable defaults only when their source settings actually change.
    const defaultsKey = JSON.stringify([defaultEscalao, defaultRegiao, forceEscalao, forceAmbito, forceLicenca, applyDefaultRegiao]);
    const [previousDefaults, setPreviousDefaults] = useState(null);
    if (previousDefaults !== defaultsKey) {
        setPreviousDefaults(defaultsKey);
        if (!(typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('filters'))) {
            setIncludeUnknownCategories(!(forceEscalao || (defaultEscalao && defaultEscalao !== 'Todos')));
            setSelectedEscaloes(forceEscalao ? [forceEscalao] : defaultEscalao && defaultEscalao !== 'Todos' ? [defaultEscalao] : []);
            setSelectedAmbito(forceAmbito || 'Todos');
            setSelectedLicenca(forceLicenca || 'Todas');
            setSelectedRegiao(applyDefaultRegiao ? defaultRegiao || 'Todas' : 'Todas');
        }
    }
    const effectiveSources = useMemo(() => normalizeCalendarSources(searchSources ?? (personal ? CALENDAR_SOURCES : selectedSources) ?? CALENDAR_SOURCES), [searchSources, selectedSources, personal]);
    const guestEditions=useStoredString('cycling_edition_preferences_guest','{}');
    const followsPastEditions=useMemo(()=>{try{return JSON.parse(guestEditions)?.follow===true;}catch{return false;}},[guestEditions]);
    const browsingMonth = selectedMonth && explicitYears?.length === 1 && explicitYears[0] === selectedMonth.slice(0, 4);
    const includeArchive = followsPastEditions || personal || filterByAgenda || filterByFavorites || defaultYears?.length ||
        explicitYears?.some(y => Number(y) < currentYear || Number(y) > currentYear + 1) || (!explicitYears?.length && pastEventsFilter !== 'futuros');
    const requestedYears = includeArchive ? 'all' : [currentYear, currentYear + 1].join(',');
    const eventsUrl = `/api/events?view=trust-v1&years=${requestedYears}&sources=${effectiveSources.join(',')}`;
    const initialSourceEvents = useMemo(() => {
        const rows = selectCalendarSources(initialEvents, effectiveSources);
        if (rows && initialIndex) rememberEditions(rows, initialIndex);
        return rows;
    }, [initialEvents, initialIndex, effectiveSources]);
    const eventsCacheKey = `cycling_calendar_minimal_v5_${requestedYears}_${forceAmbito || 'Todos'}_${[...effectiveSources].sort().join(',')}`;
    const [optionsLoaded,setOptionsLoaded]=useState(false);
    const loadEvents=async(force=false)=>{
        try{return publicRows(await catalogue.read(force),requestedYears,effectiveSources);}
        catch{return fetcher(eventsUrl);}
    };
    const { data: fetchedEvents, error, isLoading: loading, mutate } = useSWR(
        effectiveSources.length ? [eventsUrl, forceAmbito || 'Todos'] : null,
        () => loadEvents(personal && new URLSearchParams(location.search).get('plan')==='editions'),
        {
            fallbackData: includeArchive ? undefined : initialSourceEvents,
            revalidateOnMount: true,
            revalidateOnFocus: false, // The lightweight sync check refreshes only changed data.
            revalidateIfStale: true,
            dedupingInterval: 120000 // Cache for 2 minutes in memory
        }
    );

    useEffect(() => {
        const refresh = event => { if(catalogue.expect(event.detail))mutate().catch(()=>{}); };
        window.addEventListener('calendar-data-updated', refresh);
        return () => window.removeEventListener('calendar-data-updated', refresh);
    }, [mutate]);
    const mounted = useClientReady();
    const cachedRaw = useStoredString(isOffline || error ? eventsCacheKey : 'cycling_unused_fallback', '[]');
    const localCachedEvents = useMemo(() => {
        if(!isOffline&&!error)return EMPTY_EVENTS;
        try { const parsed = JSON.parse(cachedRaw); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
    }, [cachedRaw,isOffline,error]);

    useEffect(() => {
        if (!Array.isArray(fetchedEvents)) return;
        const save = () => writeStored(eventsCacheKey, JSON.stringify(fetchedEvents));
        if (window.requestIdleCallback) {
            const id = window.requestIdleCallback(save, {timeout:2000});
            return () => window.cancelIdleCallback(id);
        }
        const timer = setTimeout(save, 100);
        return () => clearTimeout(timer);
    }, [fetchedEvents, eventsCacheKey]);
    const events = useMemo(() => {
        if (!effectiveSources.length) return EMPTY_EVENTS;
        const records = chooseCalendarEvents(fetchedEvents, localCachedEvents, { offline: isOffline, failed: !!error });
        return records.length ? calendarEditions(records, toCalendarListEvent) : EMPTY_EVENTS;
    }, [fetchedEvents, localCachedEvents, isOffline, error, effectiveSources.length]);

    const collection = useMyEvents(events);

    useEffect(() => {
        if (!isOffline && !error && Array.isArray(fetchedEvents) && !forceAmbito && !forceLicenca && !forceEscalao && !filterLeisure) {
            const save=()=>{try { saveOfflineCatalogue(localStorage, events, new Date(), { season: includeArchive ? null : currentYear, sources: effectiveSources }); } catch { /* Storage may be blocked. */ }};
            if(window.requestIdleCallback){const id=window.requestIdleCallback(save,{timeout:2500});return ()=>window.cancelIdleCallback(id);}
            const timer=setTimeout(save,300);return ()=>clearTimeout(timer);
        }
    }, [isOffline, error, fetchedEvents, forceAmbito, forceLicenca, forceEscalao, filterLeisure, events, includeArchive, currentYear, effectiveSources]);
    const { favorites, isSignedIn, editionPreferences, markedSet, isMarked, statusFor } = collection;

    const scopedEvents = useMemo(() => personal ? events.filter(event => {
        const status = statusFor(event);
        return matchesPersonalFilter(personalFilter, status, isMarked(event.id, 'event', event._allIds || [])) && (participationFilter === 'all' || status === participationFilter);
    }) : events, [personal, events, personalFilter, participationFilter, statusFor, isMarked]);
    const selectedYears = useMemo(() => explicitYears || defaultYears || Array.from(new Set([
        String(currentYear), String(currentYear + 1),
        ...events.map(event => event.sortDate?.slice(0, 4)).filter(year => year && (personal || Number(year) >= currentYear)),
    ])).sort(), [explicitYears, defaultYears, currentYear, events, personal]);

    const searchFilters = { ...limits, searchTerm, selectedLocation, selectedYears: explicitYears, selectedEscaloes, includeUnknownCategories, selectedAmbito, selectedLicenca, selectedRegiao, selectedDistrito, monthFrom, monthTo, selectedTags, selectedType, pastEventsFilter, quickPeriod, selectedMonth, selectedDay, viewMode, sources: effectiveSources };
    function applySearch(raw) {
        const value = normalizeSearch(raw);
        if (!value) return;
        setLimits({maxKm:value.maxKm,maxEuro:value.maxEuro,maxGain:value.maxGain});
        setSearchTerm(value.searchTerm || ''); setSelectedLocation(value.selectedLocation || ''); setSelectedYears(value.selectedYears?.length ? value.selectedYears : null);
        setSelectedEscaloes(forceEscalao ? [forceEscalao] : value.selectedEscaloes || []);
        setIncludeUnknownCategories(value.includeUnknownCategories);
        setSelectedAmbito(forceAmbito || value.selectedAmbito || 'Todos'); setSelectedLicenca(forceLicenca || value.selectedLicenca || 'Todas');
        setSelectedRegiao(value.selectedRegiao || 'Todas'); setSelectedDistrito(value.selectedDistrito || 'Todos');
        setMonthFrom(value.monthFrom || 1); setMonthTo(value.monthTo || 12); setSelectedTags(value.selectedTags || []);
        setSelectedType(value.selectedType || 'Todos'); setPastEventsFilter(value.pastEventsFilter || defaultPastEventsFilter); setQuickPeriod(['weekend', 'month','open'].includes(value.quickPeriod) ? value.quickPeriod : '');
        setSelectedMonth(value.selectedMonth || null); setSelectedDay(value.selectedDay || null); setViewMode(value.viewMode || 'list');
        setSearchSources(value.sources ?? null);
    }
    const urlReadyRef = useRef(false);
    const applySearchRef = useRef(applySearch);

    useEffect(() => { applySearchRef.current = applySearch; });

    useEffect(() => {
        const restore = () => {
            const params=new URLSearchParams(window.location.search);
            const value = decodeSearch(params.get('filters'));
            if(personal){
                const editions=params.get('plan')==='editions';
                setEditionIds(editions ? new URLSearchParams(location.hash.slice(1)).getAll('id') : []);
                setPlanView(editions?'editions':params.get('plan')==='season'?'season':params.get('plan')==='week'?'week':
                    params.get('plan')==='list'||value||params.has('compare')||window.location.pathname==='/agenda'||window.location.hash?'list':'week');
                setEditId(params.get('participation'));
            }
            if (value) applySearchRef.current(value);
            else if (urlReadyRef.current) applySearchRef.current({});
            urlReadyRef.current = true;
            setUrlReady(true);
        };
        restore();
        window.addEventListener('popstate', restore);
        return () => window.removeEventListener('popstate', restore);
    }, [personal]);
    const serializedSearch = JSON.stringify(searchFilters);

    useEffect(()=>{
        if(!mounted||!urlReady)return;
        delete document.documentElement.dataset.ccBoot;
        window.dispatchEvent(new Event('cycling-app-ready'));
    },[mounted,urlReady]);

    useEffect(() => {
        if (!urlReady) return;
        const timer = setTimeout(() => {
            const url = new URL(searchUrl(window.location.href, JSON.parse(serializedSearch)));
            if(personal){
                url.searchParams.delete('participation');
                if(!editionIds.length && url.hash.startsWith('#id='))url.hash='';
                url.searchParams.set('plan',planView);
                if(planView!=='list')url.searchParams.delete('filters');
            }
            const event = new URLSearchParams(window.location.search).get('event');
            if (event) url.searchParams.set('event', event);
            window.history.replaceState(window.history.state, '', url);
        }, 350);
        return () => clearTimeout(timer);
    }, [serializedSearch, urlReady, personal, planView, editionIds.length]);
    // A Google-only view must not flash an empty list during first sync.
    const waitingForCalendar = collection.isLoading && (filterByAgenda || (personal && planView !== 'editions' &&
        (personalFilter === 'calendar' || scopedEvents.length === 0)));
    const isInitialLoading = waitingForCalendar || (personal && collection.personalLoading) || (loading && events.length === 0) || (!initialEvents && !mounted && events.length === 0);
    // Track search queries with debounce

    useEffect(() => {
        if (!searchTerm || searchTerm.trim().length < 3) return;
        const timer = setTimeout(() => {
            trackEvent('SEARCH', {
                path: typeof window !== 'undefined' ? window.location.pathname : '/',
                metadata: { query: searchTerm.trim() }
            });
        }, 1500);
        return () => clearTimeout(timer);
    }, [searchTerm]);

    const matchingEvents = useMemo(() => {
        let filtered = filterEvents(scopedEvents, {
            filterByFavorites: personal || filterByFavorites, favorites: personal ? scopedEvents.map(event => event.id) : favorites,
            ...limits,today,filterByAgenda, markedSet, filterLeisure,
            searchTerm,
            selectedYears,
            selectedEscaloes: forceEscalao ? [forceEscalao] : selectedEscaloes,
            includeUnknownCategories,
            selectedAmbito: forceAmbito || selectedAmbito,
            selectedLicenca: forceLicenca || selectedLicenca,
            selectedRegiao,
            selectedDistrito, selectedLocation,
            monthFrom,
            monthTo,
            selectedTags,
            selectedType
        });
        filtered = filterCalendarByDate(filtered, pastEventsFilter, today, selectedYears);
        if (personal && explicitYears?.length) filtered = filterEvents(filtered, { selectedYears: explicitYears });
        filtered = filtered.filter(event => matchesPeriod(event, quickPeriod));
        return sortCalendarEvents(filtered, favorites);
    }, [limits,scopedEvents, personal, explicitYears, searchTerm, selectedYears, selectedEscaloes, includeUnknownCategories, selectedAmbito, selectedLicenca, selectedRegiao, selectedDistrito, selectedLocation, monthFrom, monthTo, selectedTags, selectedType, pastEventsFilter, filterByFavorites, filterByAgenda, filterLeisure, markedSet, favorites, forceEscalao, forceAmbito, forceLicenca, quickPeriod, today]);

    const registrationItems=useMemo(()=>{
        if(!personal||viewMode!=='calendar')return [];
        const items=calendarMilestones(events,collection.markedEntries).filter(item=>participationFilter==='all'||item.event&&statusFor(item.event)===participationFilter);
        return filterCalendarMilestones(items,{...limits,today,searchTerm,selectedLocation,selectedYears:explicitYears,selectedEscaloes,includeUnknownCategories,selectedAmbito,selectedLicenca,selectedRegiao,selectedDistrito,monthFrom,monthTo,selectedTags,selectedType,pastEventsFilter,quickPeriod},today);
    },[limits,personal,viewMode,events,collection.markedEntries,participationFilter,statusFor,searchTerm,selectedLocation,explicitYears,selectedEscaloes,includeUnknownCategories,selectedAmbito,selectedLicenca,selectedRegiao,selectedDistrito,monthFrom,monthTo,selectedTags,selectedType,pastEventsFilter,quickPeriod,today]);
    const calendarMonth = useMemo(()=>selectedMonth || personalCalendarMonth([...matchingEvents,...registrationItems.map(item=>item.datedEvent)], today),[selectedMonth,matchingEvents,registrationItems,today]);
    const visibleRegistrationItems=registrationItems.filter(item=>selectedDay?item.day===selectedDay:item.day.startsWith(calendarMonth));
    const filteredEvents = useMemo(() => calendarResults(matchingEvents, viewMode, calendarMonth, selectedMonth, selectedDay), [viewMode, matchingEvents, calendarMonth, selectedDay, selectedMonth]);
    const resultYear = useMemo(() => {
        const years = new Set(filteredEvents.map(event => eventDateDisplay(event).year).filter(Boolean));
        return years.size === 1 ? [...years][0] : null;
    }, [filteredEvents]);
    const allPersonalEvents = useMemo(() => events.filter(event => statusFor(event)), [events, statusFor]);
    const nextRace = personal && planView==='list' ? nextPersonalEvent(allPersonalEvents, today, event=>{
        const dates=eventDateDisplay(event);
        return collection.planFor(event)?.role!=='backup' && !collection.weekends.some(day=>onWeekend(dates,day));
    }) : null;
    const nextRaceDate = nextRace ? eventDateDisplay(nextRace).start : null;
    const locationOptions = useMemo(() => publishedLocationOptions(events), [events]);

    const filterCount = [personalFilter === 'calendar', participationFilter !== 'all', Object.values(limits).some(n=>n!=null),selectedLocation, selectedDistrito !== 'Todos', selectedRegiao !== 'Todas', selectedTags.length, selectedType !== 'Todos', selectedEscaloes.length, quickPeriod, selectedAmbito !== (forceAmbito || 'Todos'), selectedLicenca !== (forceLicenca || 'Todas'), !browsingMonth && explicitYears?.length, monthFrom !== 1 || monthTo !== 12].filter(Boolean).length;
    const hasFilters = filterCount > 0 || searchTerm || selectedDay || quickPeriod || (!browsingMonth && pastEventsFilter !== defaultPastEventsFilter);

    const showMonthNavigation = Boolean(selectedMonth) || viewMode === 'calendar';
    const previousMonth = shiftMonth(calendarMonth, -1);
    const nextMonth = shiftMonth(calendarMonth, 1);
    const monthLabel = month => formatMonthHeading(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, language) + ' ' + month.slice(0, 4);
    const feedRef = useRef(null);
    const monthHeadingRef = useRef(null);
    const jumpToMonth = useRef(false);
    const dayHeadingRef = useRef(null);
    const dayNavigation = useRef(null);

    // Only move the viewport after an explicit selection, never on a catalogue refresh.
    useEffect(() => {
        const action = dayNavigation.current;
        if (!action) return;
        dayNavigation.current = null;
        const target = selectedDay ? dayHeadingRef.current : feedRef.current?.querySelector(`[data-day="${action}"]`);
        target?.focus({ preventScroll: true });
        target?.scrollIntoView({ block: selectedDay ? 'start' : 'center', behavior: 'instant' });
    }, [selectedDay]);

    useEffect(() => {
        if (!jumpToMonth.current) return;
        jumpToMonth.current = false;
        monthHeadingRef.current?.focus({ preventScroll: true });
        if (feedRef.current) window.scrollBy({ top: feedRef.current.getBoundingClientRect().top, behavior: 'instant' });
    }, [calendarMonth]);

    const browseMonth = (month, fromFooter = false) => {
        jumpToMonth.current = month !== calendarMonth && (fromFooter || feedRef.current?.getBoundingClientRect().top < 0);
        setSelectedMonth(month);
        setSelectedDay(null);
        setSelectedYears([month.slice(0, 4)]);
        setMonthFrom(1); setMonthTo(12);
        setPastEventsFilter(personal ? (month < today.slice(0, 7) ? 'passados' : month > today.slice(0, 7) ? 'futuros' : pastEventsFilter) : 'todos'); setQuickPeriod('');
    };
    const chooseDay = day => {
        dayNavigation.current = day;
        setSelectedMonth(calendarMonth);
        setSelectedDay(current => current === day ? null : day);
    };
    // Saving a race or refreshing the catalogue may rebuild the array without changing the search.
    const pageKey = JSON.stringify([serializedSearch, personalFilter, participationFilter]);
    const visibleCount = pagination.key === pageKey ? pagination.count : 100;
    const showMore = () => setPagination({ key: pageKey, count: visibleCount + 100 });
    const uniqueEscaloes = SPECIFIC_CATEGORIES;
    const uniqueAmbitos = ['Todos', ...new Set(events.flatMap(e => [e.ambito, ...(e._mergedScopes || [])]).filter(Boolean))];
    const uniqueLicencas = ['Todas', ...new Set(events.map(e => e.licenca).filter(Boolean))];
    const TODAS_AS_REGIOES = [
        'AC Minho', 'AC Porto', 'AC Vila Real', 'AC Beira Litoral', 'AC Beira Alta',
        'AC Beira Interior', 'AC Santarém', 'AC Setúbal', 'AC Algarve', 'AC Madeira', 'AC Açores'
    ];
    const uniqueRegioes = ['Todas', ...new Set([...TODAS_AS_REGIOES, ...events.map(e => e.regiao).filter(r => r)])];
    const distritosList = useMemo(()=>[...new Set(events.map(e => e.distrito).filter(d => cleanLocation(d)))].sort(),[events]);
    const uniqueDistritos = ['Todos', ...distritosList];
    const availableTags = useMemo(()=>[...new Set(events.flatMap(e => getEventRaceTypes(e)).flatMap(tag => [getRaceTypeFamily(tag), tag]).filter(Boolean))].sort(),[events]);
    const monthNames = MONTH_FULL[language] || MONTH_FULL.pt;
    const eventYears = useMemo(() => {
        return [...new Set(events.map(e => e.sortDate ? new Date(e.sortDate).getFullYear().toString() : (e.date ? e.date.match(/20\d\d/)?.[0] : null)).filter(Boolean))].sort();
    }, [events]);
    const defaultYearsList = useMemo(() => [
        (currentYear - 2).toString(),
        (currentYear - 1).toString(),
        currentYear.toString(),
        (currentYear + 1).toString()
    ], [currentYear]);

    const availableYears = useMemo(() => {
        return Array.from(new Set([...defaultYearsList, ...(archiveYears || []), ...eventYears])).sort();
    }, [defaultYearsList, archiveYears, eventYears]);
    const onSearchChange = e => { setSearchTerm(e.target.value); };
    const rememberReturn = () => writeStored('cycling_calendar_return', new URL(searchUrl(window.location.href, searchFilters)).pathname + new URL(searchUrl(window.location.href, searchFilters)).search);

    const onYearToggle = (y) => {
        const newYears = selectedYears.includes(y)
            ? selectedYears.filter(yr => yr !== y)
            : [...selectedYears, y];
        if (!newYears.length) return;
        setSelectedMonth(null);
        setSelectedDay(null);
        setSelectedYears(newYears);
        if (newYears.some(year => Number(year) < currentYear)) { setPastEventsFilter('todos'); setQuickPeriod(''); }
    };
    const onMonthFromChange = (e) => {
        setSelectedMonth(null); setSelectedDay(null);
        const val = parseInt(e.target.value);
        setMonthFrom(val);
        if (monthTo < val) setMonthTo(val);
    };
    const onMonthToChange = (e) => {
        setSelectedMonth(null); setSelectedDay(null);
        const val = parseInt(e.target.value);
        setMonthTo(val);
        if (monthFrom > val) setMonthFrom(val);
    };

    const onTagToggle = (tag) => {
        const newTags = selectedTags.includes(tag)
            ? selectedTags.filter(t => t !== tag)
            : [...selectedTags, tag];
        setSelectedTags(newTags);
    };

    const onEscalaoToggle = (esc) => {
        const newEsc = selectedEscaloes.includes(esc)
            ? selectedEscaloes.filter(e => e !== esc)
            : [...selectedEscaloes, esc];
        if (!selectedEscaloes.length) setIncludeUnknownCategories(false);
        if (!newEsc.length) setIncludeUnknownCategories(true);
        setSelectedEscaloes(newEsc);
    };

    const clearAllFilters = () => {
        setLimits({});
        setIncludeUnknownCategories(!(forceEscalao || (defaultEscalao && defaultEscalao !== 'Todos')));
        setSelectedMonth(null);
        setSelectedDay(null);
        setQuickPeriod('');
        setSelectedEscaloes(forceEscalao ? [forceEscalao] : (defaultEscalao && defaultEscalao !== 'Todos' ? [defaultEscalao] : []));
        setSelectedAmbito(forceAmbito || 'Todos');
        setSelectedLicenca(forceLicenca || 'Todas');
        setSelectedRegiao((defaultRegiao && applyDefaultRegiao) ? defaultRegiao : 'Todas');
        setSelectedDistrito('Todos'); setSelectedLocation(''); setParticipationFilter('all');
        setSelectedYears(null);
        setMonthFrom(1);
        setMonthTo(12);
        setSelectedTags([]);
        setSelectedType('Todos');
        setPastEventsFilter(defaultPastEventsFilter);
        setSearchTerm('');
        setSearchSources(null);
        setPersonalFilter('all');
    };

    const filterChip = (key, label, remove) => remove
        ? <button type="button" key={key} onClick={remove} aria-label={t('filter_remove') + ' · ' + label}>{label}<X size={14} aria-hidden="true"/></button>
        : <span key={key}>{label}</span>;
    const copy = key => calendarText(language, key);
    const searchRef = useRef(null);
    const [previewId, setPreviewId] = useState(null);
    const [previewDialog, setPreviewDialog] = useState(false);
    const preview = filteredEvents.slice(0,visibleCount).find(event => event.id === previewId) || filteredEvents[0];
    const showList = viewMode === 'list' || !!selectedDay;
    const showPreview = showList && !isInitialLoading && !!preview;
    const dialogOpen = previewDialog && preview?.id === previewId;
    const dismissFilters = () => { setShowFilters(false); setShowEscalaoHelp(false); };
    const closePreview = () => setPreviewDialog(false);

    const choosePreview = event => {
        setPreviewId(event.id);
        setPreviewDialog(viewMode === 'calendar' || window.matchMedia('(max-width: 870px)').matches);
        trackEvent('EVENT_OPEN', { targetId: event.id });
    };

    const allMonths = () => {
        setViewMode('list');
        setSelectedDay(null);
        setSelectedMonth(null);
        if (browsingMonth) {
            setSelectedYears(null);
            setPastEventsFilter(defaultPastEventsFilter);
        }
    };
    const toggleCompare = id => setCompared(ids => ids.includes(id) ? ids.filter(key => key !== id)
        : ids.length < 4 ? [...ids, id] : ids);
    const endComparison = () => { setComparing(false); setCompared([]); };

    useEffect(() => {
        function compare() {
            setPlanView('list');
            setViewMode('list');
            setComparing(true);
            feedRef.current?.scrollIntoView({block:'start'});
        }
        function shortcut(e) {
            if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input,textarea,select,[contenteditable],dialog,[role=dialog]')) return;
            e.preventDefault();
            searchRef.current?.focus();
        }
        const media = window.matchMedia('(max-width: 870px)');
        media.addEventListener('change', closePreview);
        window.addEventListener('keydown', shortcut);
        window.addEventListener('calendar-compare', compare);
        if (new URLSearchParams(location.search).has('compare')) {
            compare();
            const url = new URL(location.href);
            url.searchParams.delete('compare');
            window.history.replaceState(window.history.state, '', url);
        }
        return () => {
            media.removeEventListener('change', closePreview);
            window.removeEventListener('keydown', shortcut);
            window.removeEventListener('calendar-compare', compare);
        };
    }, []);

    const editParticipation = event => { closePreview(); setEditId(event.id); };
    function applyPeriod(value) {
        setPastEventsFilter(value);
        setSelectedMonth(null);
        setSelectedDay(null);
        setSelectedYears(null);
        setQuickPeriod('');
    }
    const periodOptions = ['futuros', 'passados', 'todos'].map((value, i) => ({value, label: ui(['upcoming', 'history', 'allDates'][i])}));
    const useList = !Planner || planView==='list';
    const previewCollection = Planner ? {...collection,editParticipation} : collection;
    return (
        <div className={layout.page}>
            {personal && collection.isLoading && !isInitialLoading && <small role="status" className="text-muted">{experienceText(language, 'googleSync')}</small>}
            {Planner && <Planner key={collection.accountId||'guest'} events={allPersonalEvents} catalogue={events} collection={collection}
                editionIds={editionIds} nextLink={nextRace && nextRaceDate && <Link prefetch={false} href={eventPath(nextRace)} onClick={rememberReturn} className={layout.nextLink}
                    title={[formatEventTitle(nextRace.title),formatEventLocation(nextRace)].filter(Boolean).join(' · ')}>
                    {ui('nextEvent')} <ArrowRight size={16} aria-hidden="true" />
                </Link>}
                today={today} view={planView} setView={view=>{setEditionIds([]);setPlanView(view);}} editId={editId} setEditId={setEditId}
                loading={isInitialLoading||!urlReady} error={error} offline={isOffline} retry={()=>mutate(loadEvents(true),{revalidate:false}).catch(()=>{})} />}
            {!useList && <FavoriteChanges events={events} favorites={favorites} ready={Array.isArray(fetchedEvents) && !error && !isOffline} onSelect={setSelectedEvent} />}
            {useList && <>
            <header className={Planner ? layout.savedTools : layout.top}>
                {!Planner && <h1>{hero ? <><span>{copy('title')}</span><span>{copy('short')}</span></> : pageTitle}</h1>}
                <label className={layout.search}>
                    <Search size={18}/><input ref={searchRef} type="search" aria-label={t('ui_search_label')}
                        placeholder={copy('search')} value={searchTerm} onChange={onSearchChange}/>
                    {!searchTerm && <kbd>/</kbd>}
                </label>
                {personal && <select className={layout.savedPeriod} aria-label={t('filter_past_upcoming')} value={pastEventsFilter} onChange={e => applyPeriod(e.target.value)}>
                    {periodOptions.map(({value, label}) => <option key={value} value={value}>{label}</option>)}
                </select>}
                <select className={layout.month} aria-label={t('ui_month_calendar')} value={viewMode === 'calendar' ? calendarMonth : selectedMonth || ''}
                    onChange={e => e.target.value ? browseMonth(e.target.value) : allMonths()}>
                    <option value="">{copy('dates')}</option>
                    {[...new Set([String(currentYear), String(currentYear+1), calendarMonth.slice(0,4), ...availableYears.slice().reverse()])].map(year =>
                        <optgroup key={year} label={year}>
                            {monthNames.map((name, i) => <option key={i} value={year+'-'+String(i+1).padStart(2,'0')}>{name} {year}</option>)}
                        </optgroup>)}
                </select>
                <button className={layout.filter} type="button" onClick={() => setShowFilters(true)} aria-expanded={showFilters} aria-haspopup="dialog">
                    <SlidersHorizontal size={17}/>{ui('filters')}{filterCount > 0 && <small>{filterCount}</small>}
                </button>
            </header>
            {pageIntro}
            {personal && collection.personalError && <p role="alert">{trPersonal('loadError')} <button type="button" onClick={collection.refreshPersonal}>{t('btn_try_again')}</button></p>}
            {filterByFavorites && <FavoriteEditionControls preferences={editionPreferences} isSignedIn={isSignedIn} />}
            {filterByFavorites && <FavoriteChangeControls />}
                {isOffline && (
                    <div className="mb-3.5 py-2 px-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs sm:text-sm font-medium flex items-center justify-center gap-2 animate-fade-in shadow-sm">
                        <WifiOff size={15} className="text-amber-500 shrink-0" />
                        <span>{t('offline_mode_banner')}</span>
                    </div>
                )}
            <div className={layout.quick} data-personal={personal}>
                    {personal ? <>
                        <div className={styles.periods} role="group" aria-label={t('filter_past_upcoming')}>
                            {periodOptions.map(({value, label}) => <button key={value} type="button" aria-pressed={pastEventsFilter === value} onClick={() => applyPeriod(value)}>{label}</button>)}
                        </div>
                    </> : <>
                <div className={layout.chips} role="group" aria-label={t('planning_modality')}>
                    {['', ...quickTags].map(tag => <button key={tag} type="button"
                        aria-pressed={tag ? selectedTags.length === 1 && selectedTags[0] === tag : selectedTags.length === 0}
                        onClick={() => setSelectedTags(tag ? [tag] : [])}>
                        {tag === 'Passeio / Lazer' ? ui('leisureShort') : tag === 'BTT Enduro' ? 'Enduro' : tag ? translateTag(tag, language) : ui('allDisciplines')}
                    </button>)}
                </div>
                    </>}
                </div>
            {hasFilters && <div className={layout.summaryFilters}>
                <button type="button" onClick={clearAllFilters}><X size={14}/>{t('filter_clear_all')}</button>
                {personalFilter === 'calendar' && filterChip('calendar', 'Google Calendar', () => setPersonalFilter('all'))}
                {participationFilter !== 'all' && filterChip('participation', trPersonal(participationFilter), () => setParticipationFilter('all'))}
                {selectedEscaloes.map(value => filterChip(value, translateEscalao(value, language), !forceEscalao && (() => onEscalaoToggle(value))))}
                {selectedTags.filter(tag => personal || selectedTags.length > 1 || !quickTags.includes(tag)).map(tag => filterChip(tag, translateTag(tag,language), () => onTagToggle(tag)))}
                {selectedAmbito !== 'Todos' && filterChip('scope', translateAmbito(selectedAmbito,language), !forceAmbito && (() => setSelectedAmbito('Todos')))}
                {selectedLicenca !== 'Todas' && filterChip('license', translateLicenca(selectedLicenca,language), !forceLicenca && (() => setSelectedLicenca('Todas')))}
                {selectedRegiao !== 'Todas' && filterChip('region', selectedRegiao, () => setSelectedRegiao('Todas'))}
                {quickPeriod && filterChip('period', t(quickPeriod === 'weekend' ? 'planning_weekend' : quickPeriod === 'open' ? 'planning_open' : 'planning_month'), () => setQuickPeriod(''))}
                {!browsingMonth && !!explicitYears?.length && filterChip('years', explicitYears.join(', '), () => setSelectedYears(null))}
                {(monthFrom !== 1 || monthTo !== 12) && filterChip('months', monthNames[monthFrom-1] + ' – ' + monthNames[monthTo-1], () => { setMonthFrom(1); setMonthTo(12); })}
                {Object.keys(limits).filter(key => limits[key] != null).map(key => filterChip(key, raceText(language,key) + ' ≤ ' + limits[key], () => setLimits({...limits,[key]:undefined})))}
                {selectedType !== 'Todos' && filterChip('type', selectedType === 'Etapas' ? ui('stages') : selectedType === 'Vários Dias' ? ui('multiDay') : t('filter_single_day'), () => setSelectedType('Todos'))}
                {selectedDistrito !== 'Todos' && filterChip('district', selectedDistrito, () => setSelectedDistrito('Todos'))}
                {selectedLocation && filterChip('place', selectedLocation, () => setSelectedLocation(''))}
            </div>}
            {showFilters && <Sheet label={ui('filters')} dismiss={dismissFilters}>
                <div className={layout.filters}>
                    <div className={layout.bar}>
                        <h2>{ui('filters')}</h2>
                        <button aria-label={t('action_close')} onClick={dismissFilters}><X size={21}/></button>
                    </div>
                    <div className={layout.fields}>
                        {personal && <FilterGroup icon={CalendarCheck} label={trPersonal('status')+' · Google Calendar'} values={[personalFilter==='calendar' && 'Google Calendar', participationFilter!=='all' && trPersonal(participationFilter)]}>
                            <div className={styles.personalTabs} role="group" aria-label={trPersonal('title')}>
                                {['all', 'calendar'].map(status => <button key={status} type="button" aria-pressed={personalFilter === status} onClick={() => {
                                    setPersonalFilter(status); setSelectedMonth(null); setSelectedDay(null);
                                }}>{status === 'calendar' && <CalendarCheck size={16} aria-hidden="true" />}{status === 'calendar' ? 'Google Calendar' : ui('allEvents')}<small>{status === 'calendar' ? events.filter(event => isMarked(event.id, 'event', event._allIds || [])).length : allPersonalEvents.length}</small></button>)}
                            </div>
                            {personalFilter === 'calendar' && <p className={styles.collectionNote}><Info size={14} aria-hidden="true" />{ui('googleNote')}</p>}
                            <select className={styles.participationFilter} aria-label={trPersonal('status')} value={participationFilter} onChange={e => { setParticipationFilter(e.target.value); setSelectedMonth(null); setSelectedDay(null); }}><option value="all">{ui('allStates')}</option>{['interested','going','registered'].map(value => <option key={value} value={value}>{trPersonal(value)}</option>)}</select>
                        </FilterGroup>}
                        {(activeFilters.includes('escalao') || forceEscalao) &&
                            <FilterGroup icon={Users} label={t('filter_categories')}
                                values={selectedEscaloes.map(esc => translateEscalao(esc, language))}>
                                {!forceEscalao && <>
                                    <button type="button" className={layout.help} onClick={() => setShowEscalaoHelp(true)}>
                                        <HelpCircle size={16}/>{t('escalao_modal_title')}
                                    </button>
                                    <div className={layout.choices}>
                                        {uniqueEscaloes.map(esc => <button key={esc} onClick={() => onEscalaoToggle(esc)}
                                            aria-pressed={selectedEscaloes.includes(esc)}>{translateEscalao(esc, language)}</button>)}
                                    </div>
                                </>}
                                {(selectedEscaloes.length > 0 || forceEscalao) && <div>
                                    <label className={layout.include}><input type="checkbox" checked={includeUnknownCategories}
                                        onChange={e => setIncludeUnknownCategories(e.target.checked)}/>{trustText(language,'includeUnknown')}</label>
                                    <p>{trustText(language,'unknownNote')}</p>
                                </div>}
                            </FilterGroup>}
                        <FilterGroup icon={Trophy} label={copy('type')} values={[
                            selectedAmbito !== 'Todos' && translateAmbito(selectedAmbito,language),
                            selectedType !== 'Todos' && (selectedType === 'Etapas' ? ui('stages') : selectedType === 'Vários Dias' ? ui('multiDay') : t('filter_single_day')),
                            selectedLicenca !== 'Todas' && translateLicenca(selectedLicenca,language),
                        ]}>
                            <div className={layout.grid}>
                                {!forceAmbito && <label>{t('filter_scope')}
                                    <select value={selectedAmbito} onChange={e => setSelectedAmbito(e.target.value)}>
                                        {uniqueAmbitos.map(opt => <option key={opt} value={opt}>{opt === 'Todos' ? t('filter_all_scopes') : translateAmbito(opt, language)}</option>)}
                                    </select>
                                </label>}
                                <label>{copy('format')}
                                    <select value={selectedType} onChange={e => setSelectedType(e.target.value)}>
                                        <option value="Todos">{t('filter_all_types')}</option>
                                        <option value="Etapas">{t('filter_stages')}</option>
                                        <option value="Um Dia">{t('filter_single_day')}</option>
                                        <option value="Vários Dias">{ui('multiDay')}</option>
                                    </select>
                                </label>
                                {!forceLicenca && <label>{t('filter_license')}
                                    <select value={selectedLicenca} onChange={e => setSelectedLicenca(e.target.value)}>
                                        {uniqueLicencas.map(opt => <option key={opt} value={opt}>{opt === 'Todas' ? t('filter_all_licenses') : translateLicenca(opt, language)}</option>)}
                                    </select>
                                </label>}
                            </div>
                        </FilterGroup>
                        <FilterGroup icon={Bike} label={t('planning_modality')}
                            values={selectedTags.map(tag => translateTag(tag,language))}>
                            <div className={layout.choices}>
                                <button type="button" onClick={() => setSelectedTags([])} aria-pressed={!selectedTags.length}>{copy('all')}</button>
                                {availableTags.map(tag => <button key={tag} onClick={() => onTagToggle(tag)}
                                    aria-pressed={selectedTags.includes(tag)}>{translateTag(tag,language)}</button>)}
                            </div>
                        </FilterGroup>
                        <FilterGroup icon={MapPin} label={ui('location')} values={[
                            selectedLocation, selectedDistrito !== 'Todos' && selectedDistrito, selectedRegiao !== 'Todas' && selectedRegiao
                        ]}>
                            <div className={layout.grid}>
                                <label>{ui('location')}
                                    <input type="search" list="calendar-published-locations" placeholder={ui('location')}
                                        value={selectedLocation} onChange={e => setSelectedLocation(e.target.value)}/>
                                </label>
                                <datalist id="calendar-published-locations">{locationOptions.map(location => <option key={location} value={location} />)}</datalist>
                                <label>{t('filter_district')}<select value={selectedDistrito} onChange={e => setSelectedDistrito(e.target.value)}>{uniqueDistritos.map(d => <option key={d} value={d}>{d === 'Todos' ? t('filter_all_districts') : d}</option>)}</select></label>
                                {(activeFilters.includes('regiao') || hero) && <label>{t('filter_region')}
                                    <select value={selectedRegiao} onChange={e => setSelectedRegiao(e.target.value)}>
                                        {uniqueRegioes.map(opt => <option key={opt} value={opt}>{opt === 'Todas' ? t('filter_all_regions') : opt}</option>)}
                                    </select>
                                </label>}
                            </div>
                        </FilterGroup>
                        <FilterGroup icon={Calendar} label={copy('date')} values={[
                            selectedDay || (selectedMonth && monthLabel(selectedMonth)),
                            quickPeriod && t(quickPeriod === 'weekend' ? 'planning_weekend' : quickPeriod === 'open' ? 'planning_open' : 'planning_month'),
                            !selectedMonth && !quickPeriod && ui(pastEventsFilter === 'futuros' ? 'upcoming' : pastEventsFilter === 'passados' ? 'history' : 'allDates'),
                            !browsingMonth && explicitYears?.join(', '),
                            (monthFrom !== 1 || monthTo !== 12) && monthNames[monthFrom-1] + ' – ' + monthNames[monthTo-1],
                        ]}>
                            {!personal && <div className={layout.choices}>
                                {['', 'weekend', 'month', 'open'].map(period => <button key={period} type="button" aria-pressed={quickPeriod === period} onClick={() => { setSelectedMonth(null); setSelectedDay(null); setQuickPeriod(period); setPastEventsFilter('futuros'); setSelectedYears(null); setMonthFrom(1); setMonthTo(12); }}>{period ? t(period === 'weekend' ? 'planning_weekend' : period === 'open' ? 'planning_open' : 'planning_month') : pastEventsFilter === 'futuros' ? ui('upcoming') : ui('allDates')}</button>)}
                            </div>}
                            <div className={layout.grid}>
                                <label>{t('filter_past_upcoming')}<select value={pastEventsFilter} onChange={e => { if (browsingMonth) setSelectedYears(null); setPastEventsFilter(e.target.value); setSelectedMonth(null); setSelectedDay(null); setQuickPeriod(''); }}><option value="futuros">{t('filter_upcoming_only')}</option><option value="passados">{t('filter_past_only')}</option><option value="todos">{t('filter_all_events')}</option></select></label>
                            </div>
                            {activeFilters.includes('year') && <fieldset>
                                <legend>{t('filter_years')}</legend>
                                <div className={layout.choices}>{availableYears.map(y =>
                                    <button key={y} onClick={() => onYearToggle(y)} aria-pressed={selectedYears.includes(y)}>{y}</button>)}</div>
                            </fieldset>}
                            {activeFilters.includes('month') && <div className={layout.grid}>
                                <label>{t('filter_start_month')}
                                    <select value={monthFrom} onChange={onMonthFromChange}>
                                        {monthNames.map((name, i) => <option key={i} value={i+1}>{name}</option>)}
                                    </select>
                                </label>
                                <label>{t('filter_end_month')}
                                    <select value={monthTo} onChange={onMonthToChange}>
                                        {monthNames.map((name, i) => <option key={i} value={i+1}>{name}</option>)}
                                    </select>
                                </label>
                            </div>}
                        </FilterGroup>
                        <FilterGroup icon={Mountain} label={copy('limits')}
                            values={Object.keys(limits).filter(key => limits[key] != null).map(key => raceText(language,key) + ' ≤ ' + limits[key])}>
                            <RaceLimits events={scopedEvents} today={today} limits={limits} onChange={setLimits} language={language}/>
                        </FilterGroup>
                        <SavedSearches filters={searchFilters} apply={applySearch} defaultPastEventsFilter={defaultPastEventsFilter}/>
                    </div>
                    <div className={layout.bottom}>
                        <button type="button" onClick={clearAllFilters}>{t('filter_clear_all')}</button>
                        <button type="button" onClick={dismissFilters}>{copy('show')} <span aria-live="polite">({isInitialLoading ? '…' : filteredEvents.length})</span></button>
                    </div>
                    {showEscalaoHelp && <Sheet label={t('escalao_modal_title')} dismiss={() => setShowEscalaoHelp(false)}>
                        <div className={layout.assistant}>
                            <button onClick={() => setShowEscalaoHelp(false)} aria-label={t('action_close')}><X size={20}/></button>
                            <EscalaoAssistant embedded onApply={esc => {
                                if (!selectedEscaloes.includes(esc)) onEscalaoToggle(esc);
                                setShowEscalaoHelp(false);
                            }}/>
                        </div>
                    </Sheet>}
                </div>
            </Sheet>}
            <div className={layout.workspace} data-split={showPreview && viewMode === 'list'}>
                <section ref={feedRef} className={layout.feed} aria-label={pageTitle}>
                    {showMonthNavigation && <div className={layout.pager}>
                        <button type="button" aria-label={t('ui_previous_month')} onClick={() => browseMonth(previousMonth)}><ChevronLeft size={18} /></button>
                        <h2 ref={monthHeadingRef} tabIndex={-1} aria-live="polite">{monthLabel(calendarMonth)}</h2>
                        <button type="button" aria-label={t('ui_next_month')} onClick={() => browseMonth(nextMonth)}><ChevronRight size={18} /></button>
                        <button type="button" className={styles.todayButton} onClick={() => browseMonth(today.slice(0, 7))}>{ui('today')}</button>
                    </div>}
                    <div className={layout.toolbar} data-comparing={comparing}>
                        {comparing && <button className={layout.backCompare} onClick={() => feedRef.current?.scrollIntoView()}>{copy('compare')} ({compared.length}/4)</button>}
                        <strong role="status">{filteredEvents.length} {t(filteredEvents.length === 1 ? 'filter_counter_event' : 'filter_counter_events')}
                            {resultYear && !selectedMonth && viewMode === 'list' && <small> · {resultYear}</small>}
                            {visibleRegistrationItems.length > 0 && ' · ' + milestoneCount(language,visibleRegistrationItems.length)}</strong>
                        {(personal || filterByAgenda || filterByFavorites) && filteredEvents.length > 0 &&
                            <button type="button" title={ui('export')} aria-label={ui('export')} onClick={() => {
                                exportEventsToICS(filteredEvents, 'minhas_provas.ics'); trackEvent('ICS_EXPORT');
                            }}><Download size={17}/></button>}
                        <button type="button" aria-pressed={comparing} onClick={() => {
                            if (comparing) endComparison();
                            else { setComparing(true); setViewMode('list'); }
                        }}>
                            <Columns2 size={17}/>{comparing ? raceText(language,'close') : copy('compare')}
                        </button>
                        <button type="button" title={t(viewMode === 'list' ? 'ui_calendar' : 'ui_list')}
                            aria-label={t(viewMode === 'list' ? 'ui_calendar' : 'ui_list')}
                            onClick={() => setViewMode(viewMode === 'list' ? 'calendar' : 'list')}>
                            {viewMode === 'list' ? <Calendar size={20}/> : <List size={20}/>}
                        </button>
                    </div>
                    {comparing && <Comparison events={events.filter(e => compared.includes(e.id))} remove={removeCompared} today={today} language={language}/>}
                {viewMode === 'calendar' && <MonthCalendar expanded showHeader={false} month={calendarMonth} events={matchingEvents} milestones={registrationItems} selectedDay={selectedDay} onDay={chooseDay} onMonth={browseMonth} />}
                {selectedDay && <div className={styles.daySelection}>
                    <h3 ref={dayHeadingRef} tabIndex={-1}>
                        {new Intl.DateTimeFormat(language, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(selectedDay + 'T12:00:00Z'))}
                        <small>{filteredEvents.length} {t(filteredEvents.length === 1 ? 'filter_counter_event' : 'filter_counter_events')}</small>
                    </h3>
                    <button type="button" onClick={() => {
                        if (viewMode === 'calendar') dayNavigation.current = selectedDay;
                        setSelectedDay(null);
                    }}>{t('ui_clear_day')}<X size={14} /></button>
                </div>}
                {visibleRegistrationItems.length>0&&<section className={styles.registrationDates} aria-label={milestoneText(language,'title')}><h3>{milestoneText(language,'title')}</h3>{visibleRegistrationItems.map(item=><div key={item.id}><CalendarClock size={16} aria-hidden="true"/><span><strong>{milestoneLabel(language,item)}</strong><span>{item.event?<Link href={eventPath(item.event)}>{item.title}</Link>:item.title}</span></span><time dateTime={item.day}>{new Intl.DateTimeFormat(language,{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(item.day+'T12:00:00Z'))}{item.time&&' · '+item.time}</time></div>)}</section>}
                <FavoriteChanges events={events} favorites={favorites} ready={Array.isArray(fetchedEvents) && !error && !isOffline} onSelect={setSelectedEvent} />
                {filterByFavorites && <FavoriteSubscription />}
                {(filterByAgenda || filterByFavorites) && !isInitialLoading && <AgendaOverview mode={filterByAgenda ? "agenda" : "favorites"} events={events.filter(event => filterByAgenda ? isMarked(event.id, 'event', event._allIds || []) : favorites.includes(event.id) || event._allIds?.some(id => favorites.includes(id)))} onSelect={setSelectedEvent} />}
                {isInitialLoading && <CalendarLoading />}
                {!isInitialLoading && error && events.length === 0 && (
                    <div className={styles.empty} role="alert">
                        <AlertTriangle size={28} aria-hidden="true" />
                        <h3>{t('error_occurred')}</h3>
                        <p>{t('events_load_error')}</p>
                        <button
                            onClick={() => mutate(loadEvents(true),{revalidate:false}).catch(()=>{})}
                            className={styles.primaryButton}
                        >
                            {t('btn_try_again')}
                        </button>
                    </div>
                )}
                {!isInitialLoading && (!error || events.length > 0) && filteredEvents.length === 0 && !visibleRegistrationItems.length && (() => {
                    const associationLinks = {
                        'AC Minho': 'https://www.acm.pt/',
                        'AC Porto': 'https://acporto.org/',
                        'AC Vila Real': 'https://www.acvilareal.com/',
                        'AC Beira Litoral': 'http://www.acbeiralitoral.pt/',
                        'AC Beira Alta': 'https://www.facebook.com/acbeiraalta',
                        'AC Beira Interior': 'https://ac-beirainterior.net/',
                        'AC Santarém': 'https://ciclismosantarem.wixsite.com/ciclismo',
                        'AC Setúbal': 'https://www.facebook.com/acsetubal/',
                        'AC Algarve': 'https://www.ciclismoalgarve.pt/',
                        'AC Madeira': 'https://www.ciclismomadeira.pt/',
                        'AC Açores': 'https://www.facebook.com/aca.acores'
                    };
                    return (
                        <div className={styles.empty}>
                            <Search size={30} className="text-brand mx-auto mb-5" aria-hidden="true" />
                            <p className="text-muted mb-6 text-base">
                                {personal && !allPersonalEvents.length && personalFilter === 'all' ? trPersonal('empty') : personal && personalFilter === 'calendar' && participationFilter === 'all' && !scopedEvents.length ? trPersonal('calendarEmpty') : t('filter_no_events')}
                            </p>
                            {personal && !allPersonalEvents.length && personalFilter === 'all' ? <Link href="/" className={styles.primaryButton}>{t('page_favorites_explore_btn')}</Link> : <button type="button" onClick={clearAllFilters} className={styles.filterButton}><X size={14} />{t('filter_clear_all')}</button>}
                            {!error&&!isOffline&&<SearchSuggestions events={scopedEvents} filters={{...searchFilters,selectedYears}} context={{today,filterByFavorites,favorites,filterByAgenda,markedSet,filterLeisure,fixed:{...(forceEscalao?{selectedEscaloes:[forceEscalao]}:{}),...(forceAmbito?{selectedAmbito:forceAmbito}:{}),...(forceLicenca?{selectedLicenca:forceLicenca}:{})}}} apply={applySearch}/>}
                            {selectedRegiao !== 'Todas' && (
                                <div className="bg-surface border border-line p-8 rounded-xl max-w-lg mx-auto">
                                    <Globe size={40} className="mx-auto mb-4 text-brand" aria-hidden="true" />
                                    <h3 className="text-ink mb-3 text-xl font-medium">
                                         {t('regional_not_found_title')}
                                    </h3>
                                    <p className="text-muted mb-6 text-sm leading-relaxed">
                                         {t('regional_not_found_desc')}
                                    </p>
                                    <a
                                        href={associationLinks[selectedRegiao] || 'https://www.fpciclismo.pt/'}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-2 bg-brand-strong border border-brand-strong text-white px-6 py-3 rounded-lg no-underline font-semibold hover:brightness-110 transition-all"
                                    >
                                         {t('regional_visit_site')} ({selectedRegiao})
                                         <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                             <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"></path>
                                         </svg>
                                     </a>
                                 </div>
                            )}
                        </div>
                    );
                })()}
                    {showPreview && (<>
                        <div className={layout.list}>
                            {filteredEvents.slice(0,visibleCount).map(event =>
                                <RaceRow key={event.id} event={event} active={event.id === preview.id} select={choosePreview}
                                    collection={collection} comparing={comparing} compared={compared} toggleCompare={toggleCompare}
                                    categoryFilter={selectedEscaloes.length > 0 || forceEscalao} month={selectedMonth}
                                    today={today} showYear={!resultYear && !selectedMonth} rememberReturn={rememberReturn}/>)}
                        </div>
                        {filteredEvents.length > visibleCount && (
                            <div className="flex justify-center py-6">
                        <button type="button" className={styles.filterButton} onClick={showMore}>{t('planning_load_more')}</button>
                            </div>
                        )}
                    </>
                )}
                {showMonthNavigation && !isInitialLoading && (!error || events.length > 0) && (
                    <nav className={styles.monthPager} aria-label={t('ui_month_calendar')}>
                        <button type="button" onClick={() => browseMonth(previousMonth, true)}>
                            <ChevronLeft size={19} aria-hidden="true" />
                            <span>{t('ui_previous_month')}<strong>{monthLabel(previousMonth)}</strong></span>
                        </button>
                        <button type="button" onClick={() => browseMonth(nextMonth, true)}>
                            <span>{t('ui_next_month')}<strong>{monthLabel(nextMonth)}</strong></span>
                            <ChevronRight size={19} aria-hidden="true" />
                        </button>
                    </nav>
                )}
            </section>
                {showPreview && (dialogOpen ? <Sheet label={preview.title} dismiss={closePreview}>
                    <RacePreview key={preview.id} event={preview} collection={previewCollection} today={today} rememberReturn={rememberReturn} dismiss={closePreview}/>
                </Sheet> : viewMode === 'list' && <aside key={preview.id} className={layout.aside}>
                    <RacePreview event={preview} collection={previewCollection} today={today} rememberReturn={rememberReturn}/>
                </aside>)}
            </div>
            </>}
            {personal && <>
                <details className={styles.personalOptions} onToggle={e=>{if(e.currentTarget.open)setOptionsLoaded(true);}}><summary>{trPersonal('options')}</summary>
                    {optionsLoaded&&<><FavoriteEditionControls preferences={editionPreferences} isSignedIn={isSignedIn} />
                    <FavoriteChangeControls /><FavoriteSubscription /></>}
                    {isSignedIn&&<RegistrationReminderSettings />}
                    {!isInitialLoading && scopedEvents.length > 0 && <AgendaOverview events={scopedEvents.filter(event=>collection.planFor(event)?.role!=='backup')} onSelect={event=>{setPlanView('list');setSelectedEvent(event);}} />}
                </details></>}
        </div>
    );
}
