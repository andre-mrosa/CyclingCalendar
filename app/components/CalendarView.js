"use client";
import {RaceFacts,RaceLimits,Comparison} from './RaceFacts';
import {raceText} from '../i18n/raceFactsCopy';
import {eventLabel} from '../i18n/eventLabels';
import Link from 'next/link';

import { eventPath } from '../lib/eventDiscovery';
import { CALENDAR_SOURCES, normalizeCalendarSources, selectCalendarSources } from '../lib/calendarSources';
import { formatEventLocation, cleanLocation } from '../utils/eventLocation';
import { useClientReady, useOnline, useStoredString, writeStored } from '../hooks/useBrowserState';
import { useToday } from '../hooks/useToday';
import { FavoriteChanges, FavoriteSubscription } from './FavoritePlanning';
import { eventDateDisplay } from "../utils/eventDateDisplay";
import { useState, useEffect, useRef, useMemo, Fragment } from 'react';
import { useSettingsStore } from '../store/useSettingsStore';
import useSWR from 'swr';

import { ArrowRight, Route, Info, Calendar, CalendarClock, MapPin, Search, X, ChevronLeft, ChevronRight, Users, Heart, Star, LayoutGrid, List, HelpCircle, Filter, AlertTriangle, Check, CalendarCheck, History, WifiOff, Download, Clock, Globe } from 'lucide-react';
import { useMyEvents } from '../hooks/useMyEvents';
import { myEventsText } from '../i18n/myEventsCopy';
import { interfaceText } from '../i18n/interfaceCopy';
import { monthCollection, nextPersonalEvent, publishedLocationOptions } from '../utils/calendarInterface';
import { saveOfflineCatalogue } from '../utils/offlineSnapshot';
import {calendarMilestones,filterCalendarMilestones,milestoneText,milestoneLabel,milestoneCount} from '../utils/calendarMilestones';
import { fetchJsonDeadline } from '../utils/fetchJsonDeadline';
import { personalCalendarMonth, matchesPersonalFilter } from '../utils/personalCollection';
import GoogleCalendarAction from './GoogleCalendarAction';
import FavoriteEditionControls from './FavoriteEditionControls';
import { filterEvents } from '../utils/filterEvents';
import { mergeEvents } from '../utils/mergeEvents';
import { chooseCalendarEvents, toCalendarListEvent, sortCalendarEvents, filterCalendarByDate } from '../utils/calendarList';
import { exportEventsToICS } from '../utils/exportCalendar';
import SavedSearches from './SavedSearches';
import SearchSuggestions from './SearchSuggestions';
import EventTrust from './EventTrust';
import EventParticipation from './EventParticipation';
import FavoriteChangeControls from './FavoriteChangeControls';
import RegistrationReminderSettings from './RegistrationReminderSettings';
import {trustText} from '../i18n/trustCopy';
import {SPECIFIC_CATEGORIES} from '../utils/categoryEvidence';

import { decodeSearch, normalizeSearch, searchUrl } from '../utils/savedSearches';
import { originalEventUrl } from '../lib/publicEvent';
import EscalaoAssistant from './EscalaoAssistant';
import { trackEvent } from './AnalyticsTracker';
import { useTranslation } from '../i18n/useTranslation';
import { translateDateString, translateEscalao, translateAmbito, translateLicenca, translateTag, MONTH_FULL } from '../i18n/formatters';
import { isStageRace, getEventDiscipline, getRaceTypeFamily } from '../utils/eventClassifier';
import PageHeading from './PageHeading';
import MonthCalendar from './MonthCalendar';
import RegistrationBadge from './RegistrationBadge';
import { shiftMonth, groupEventsByDate, formatEventTitle, formatCalendarDateRange } from '../utils/calendarPresentation';
import AgendaOverview from './AgendaOverview';
import styles from './site.module.css';
import { matchesPeriod, isCancelled, conciseEscaloes } from '../utils/planning';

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

const getMonthYearInfo = eventDateDisplay;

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
    pageSubtitle = "Calendário independente de ciclismo em Portugal",
    forceAmbito = null,
    forceLicenca = null,
    forceEscalao = null,
    personal = false,
    filterByFavorites = false,
    filterByAgenda = false,
    filterLeisure = false,
    activeFilters = ['search', 'year', 'month', 'escalao', 'ambito', 'licenca', 'regiao'],
    applyDefaultRegiao = false,
    initialEvents = null,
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
    const [pagination, setPagination] = useState({ list: null, count: 100 });
    const setSelectedEvent = event => {
        const url = originalEventUrl(event?.link);
        if (url) window.open(url, '_blank', 'noopener,noreferrer');
    };
    const isOffline = !useOnline();


    // Reset editable defaults only when their source settings actually change.
    const defaultsKey = JSON.stringify([defaultEscalao, defaultRegiao, forceEscalao, forceAmbito, forceLicenca, applyDefaultRegiao]);
    const [previousDefaults, setPreviousDefaults] = useState(null);
    if (previousDefaults !== defaultsKey) {
        setPreviousDefaults(defaultsKey);
        if (!(typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('filters'))) {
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
    const initialSourceEvents = useMemo(() => selectCalendarSources(initialEvents, effectiveSources), [initialEvents, effectiveSources]);
    const eventsCacheKey = `cycling_calendar_minimal_v5_${requestedYears}_${forceAmbito || 'Todos'}_${[...effectiveSources].sort().join(',')}`;
    const syncVersion = useRef(null);
    const { data: fetchedEvents, error, isLoading: loading, mutate } = useSWR(
        effectiveSources.length ? [eventsUrl, forceAmbito || 'Todos'] : null,
        ([url]) => fetcher(url + (syncVersion.current ? '&sync=' + encodeURIComponent(syncVersion.current) : '')),
        {
            fallbackData: includeArchive ? undefined : initialSourceEvents,
            revalidateOnMount: !!includeArchive || !initialSourceEvents,
            revalidateOnFocus: false, // The lightweight sync check refreshes only changed data.
            revalidateIfStale: !!includeArchive,
            dedupingInterval: 120000 // Cache for 2 minutes in memory
        }
    );
    useEffect(() => {
        const refresh = event => { syncVersion.current = event.detail; mutate().catch(() => {}); };
        window.addEventListener('calendar-data-updated', refresh);
        return () => window.removeEventListener('calendar-data-updated', refresh);
    }, [mutate]);

    const mounted = useClientReady();
    const cachedRaw = useStoredString(eventsCacheKey, '[]');
    const localCachedEvents = useMemo(() => {
        if(!isOffline&&!error)return EMPTY_EVENTS;
        try { const parsed = JSON.parse(cachedRaw); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
    }, [cachedRaw,isOffline,error]);
    useEffect(() => {
        if (Array.isArray(fetchedEvents)) writeStored(eventsCacheKey, JSON.stringify(fetchedEvents));
    }, [fetchedEvents, eventsCacheKey]);

    const events = useMemo(() => {
        if (!effectiveSources.length) return EMPTY_EVENTS;
        const records = chooseCalendarEvents(fetchedEvents, localCachedEvents, { offline: isOffline, failed: !!error });
        return records.length ? mergeEvents(records.map(toCalendarListEvent).filter(Boolean)) : EMPTY_EVENTS;
    }, [fetchedEvents, localCachedEvents, isOffline, error, effectiveSources.length]);

    const collection = useMyEvents(events);
    useEffect(() => {
        if (!isOffline && !error && Array.isArray(fetchedEvents) && !forceAmbito && !forceLicenca && !forceEscalao && !filterLeisure) {
            const save=()=>{try { saveOfflineCatalogue(localStorage, events, new Date(), { season: includeArchive ? null : currentYear, sources: effectiveSources }); } catch { /* Storage may be blocked. */ }};
            if(window.requestIdleCallback){const id=window.requestIdleCallback(save,{timeout:2500});return ()=>window.cancelIdleCallback(id);}
            const timer=setTimeout(save,300);return ()=>clearTimeout(timer);
        }
    }, [isOffline, error, fetchedEvents, forceAmbito, forceLicenca, forceEscalao, filterLeisure, events, includeArchive, currentYear, effectiveSources]);
    const { favorites, manualFavorites, automaticFavorites, isSignedIn, editionPreferences, markedSet, isMarked, getDateConflict, statusFor } = collection;
    const scopedEvents = useMemo(() => personal ? events.filter(event => {
        const status = statusFor(event);
        return matchesPersonalFilter(personalFilter, status, isMarked(event.id, 'event', event._allIds || [])) && (participationFilter === 'all' || status === participationFilter);
    }) : events, [personal, events, personalFilter, participationFilter, statusFor, isMarked]);

    const selectedYears = useMemo(() => explicitYears || defaultYears || Array.from(new Set([
        String(currentYear), String(currentYear + 1),
        ...events.map(event => event.sortDate?.slice(0, 4)).filter(year => year && (personal || Number(year) >= currentYear)),
    ])).sort(), [explicitYears, defaultYears, currentYear, events, personal]);
    const searchFilters = { ...limits, searchTerm, selectedLocation, selectedYears: explicitYears, selectedEscaloes, includeUnknownCategories, selectedAmbito, selectedLicenca, selectedRegiao, selectedDistrito, selectedLocation, monthFrom, monthTo, selectedTags, selectedType, pastEventsFilter, quickPeriod, selectedMonth, selectedDay, viewMode, sources: effectiveSources };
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
            const value = decodeSearch(new URLSearchParams(window.location.search).get('filters'));
            if (value) applySearchRef.current(value);
            else if (urlReadyRef.current) applySearchRef.current({});
            urlReadyRef.current = true;
            setUrlReady(true);
        };
        restore();
        window.addEventListener('popstate', restore);
        return () => window.removeEventListener('popstate', restore);
    }, []);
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
            const event = new URLSearchParams(window.location.search).get('event');
            if (event) url.searchParams.set('event', event);
            window.history.replaceState(window.history.state, '', url);
        }, 350);
        return () => clearTimeout(timer);
    }, [serializedSearch, urlReady]);

    const isInitialLoading = (personal && collection.personalLoading) || (loading && events.length === 0) || (!initialEvents && !mounted && events.length === 0);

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
    const filteredEvents = useMemo(() => monthCollection(matchingEvents, calendarMonth, selectedDay, !selectedMonth), [matchingEvents, calendarMonth, selectedDay, selectedMonth]);
    const allPersonalEvents = useMemo(() => events.filter(event => statusFor(event)), [events, statusFor]);
    const nextRace = personal ? nextPersonalEvent(allPersonalEvents, today, statusFor) : null;
    const nextRaceDate = nextRace ? eventDateDisplay(nextRace).start : null;
    const locationOptions = useMemo(() => publishedLocationOptions(events), [events]);
    const filterCount = [Object.values(limits).some(n=>n!=null),selectedLocation, selectedDistrito !== 'Todos', selectedRegiao !== 'Todas', selectedTags.length, selectedType !== 'Todos', selectedEscaloes.length, !includeUnknownCategories, selectedAmbito !== (forceAmbito || 'Todos'), selectedLicenca !== (forceLicenca || 'Todas'), !browsingMonth && explicitYears?.length, monthFrom !== 1 || monthTo !== 12].filter(Boolean).length;
    const hasFilters = filterCount > 0 || searchTerm || selectedDay || quickPeriod || (!browsingMonth && pastEventsFilter !== defaultPastEventsFilter);
    const previousMonth = shiftMonth(calendarMonth, -1);
    const nextMonth = shiftMonth(calendarMonth, 1);
    const monthLabel = month => formatMonthHeading(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, language) + ' ' + month.slice(0, 4);
    const feedRef = useRef(null);
    const monthHeadingRef = useRef(null);
    const jumpToMonth = useRef(false);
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
        setSelectedMonth(calendarMonth);
        setSelectedDay(current => current === day ? null : day);
    };
    const visibleCount = pagination.list === filteredEvents ? pagination.count : 100;
    const setVisibleCount = count => setPagination({ list: filteredEvents, count: typeof count === 'function' ? count(visibleCount) : count });

    const uniqueEscaloes = SPECIFIC_CATEGORIES;
    const uniqueAmbitos = ['Todos', ...new Set(events.map(e => e.ambito).filter(Boolean))];
    const uniqueLicencas = ['Todas', ...new Set(events.map(e => e.licenca).filter(Boolean))];

    const TODAS_AS_REGIOES = [
        'AC Minho', 'AC Porto', 'AC Vila Real', 'AC Beira Litoral', 'AC Beira Alta',
        'AC Beira Interior', 'AC Santarém', 'AC Setúbal', 'AC Algarve', 'AC Madeira', 'AC Açores'
    ];
    const uniqueRegioes = ['Todas', ...new Set([...TODAS_AS_REGIOES, ...events.map(e => e.regiao).filter(r => r)])];
    const distritosList = useMemo(()=>[...new Set(events.map(e => e.distrito).filter(d => cleanLocation(d)))].sort(),[events]);
    const uniqueDistritos = ['Todos', ...distritosList];
    const availableTags = useMemo(()=>[...new Set(events.map(e => getEventDiscipline(e)).filter(Boolean))].sort(),[events]);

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

    const getDefaultSelectedYears = (evYears = eventYears) => {
        if (defaultYears) return [...defaultYears];
        const currYr = new Date().getFullYear();
        const futureAndCurrentYears = (evYears || [])
            .filter(y => {
                const parsed = parseInt(y, 10);
                return !isNaN(parsed) && parsed >= currYr;
            });
        return futureAndCurrentYears.length > 0
            ? Array.from(new Set([currYr.toString(), ...futureAndCurrentYears])).sort()
            : [currYr.toString(), (currYr + 1).toString()];
    };

    const onSearchChange = e => { setSearchTerm(e.target.value); setSelectedMonth(null); setSelectedDay(null); };
    const rememberReturn = () => writeStored('cycling_calendar_return', new URL(searchUrl(window.location.href, searchFilters)).pathname + new URL(searchUrl(window.location.href, searchFilters)).search);
    const onYearToggle = (y) => {
        const newYears = selectedYears.includes(y)
            ? selectedYears.filter(yr => yr !== y)
            : [...selectedYears, y];
        if (newYears.length > 0) setSelectedYears(newYears);
    };

    const onMonthFromChange = (e) => {
        const val = parseInt(e.target.value);
        setMonthFrom(val);
        if (monthTo < val) setMonthTo(val);
    };


    const onMonthToChange = (e) => {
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
        setSelectedEscaloes(newEsc);
    };

    const clearAllFilters = () => {
        setLimits({});
        setIncludeUnknownCategories(true);
        setSelectedMonth(null);
        setSelectedDay(null);
        setQuickPeriod('');
        setSelectedEscaloes(forceEscalao ? [forceEscalao] : (defaultEscalao && defaultEscalao !== 'Todos' ? [defaultEscalao] : []));
        setSelectedAmbito(forceAmbito || 'Todos');
        setSelectedLicenca(forceLicenca || 'Todas');
        setSelectedRegiao((defaultRegiao && applyDefaultRegiao) ? defaultRegiao : 'Todas');
        setSelectedDistrito('Todos'); setSelectedLocation(''); setParticipationFilter('all');
        setSelectedYears(getDefaultSelectedYears());
        setMonthFrom(1);
        setMonthTo(12);
        setSelectedTags([]);
        setSelectedType('Todos');
        setPastEventsFilter(defaultPastEventsFilter);
        setSearchTerm('');
        setSearchSources(null);
        setPersonalFilter('all');
    };



    return (
        <div className={`${styles.page} ${personal ? styles.personalPage : ''}`}>
            <PageHeading title={pageTitle} subtitle={personal ? pageSubtitle : t('minimal_calendar_intro')} hero={hero} icon={personal || filterByAgenda ? CalendarCheck : filterByFavorites ? Star : Calendar}>
                {nextRace && nextRaceDate && <Link prefetch={false} href={eventPath(nextRace)} onClick={rememberReturn} className={styles.nextRace}>
                    <span className={styles.nextRaceDate}><strong>{Number(nextRaceDate.slice(8))}</strong><small>{new Intl.DateTimeFormat(language, { month: 'short', timeZone: 'UTC' }).format(new Date(nextRaceDate + 'T12:00:00Z'))}</small></span>
                    <span><small>{ui('nextEvent')}</small><strong>{formatEventTitle(nextRace.title)}</strong><span>{formatEventLocation(nextRace)} · {trPersonal(statusFor(nextRace))}</span></span><ArrowRight size={16} aria-hidden="true" />
                </Link>}
            </PageHeading>
            {pageIntro}
            {personal && <>
                <div className={styles.personalTabs} role="group" aria-label={trPersonal('title')}>
                    {['all', 'calendar'].map(status => <button key={status} type="button" aria-pressed={personalFilter === status} onClick={() => {
                        setPersonalFilter(status); setSelectedMonth(null); setSelectedDay(null);
                    }}>{status === 'calendar' && <CalendarCheck size={16} aria-hidden="true" />}{status === 'calendar' ? 'Google Calendar' : ui('allEvents')}<small>{status === 'calendar' ? events.filter(event => isMarked(event.id, 'event', event._allIds || [])).length : allPersonalEvents.length}</small></button>)}
                </div>
                {personalFilter === 'calendar' && <p className={styles.collectionNote}><Info size={14} aria-hidden="true" />{ui('googleNote')}</p>}
                {collection.personalError && <p role="alert">{trPersonal('loadError')} <button type="button" onClick={collection.refreshPersonal}>{t('btn_try_again')}</button></p>}

            </>}
            {filterByFavorites && <FavoriteEditionControls preferences={editionPreferences} isSignedIn={isSignedIn} />}
            {filterByFavorites && <FavoriteChangeControls />}
            <header className={styles.calendarControls} data-expanded={showFilters}>
                {isOffline && (
                    <div className="mb-3.5 py-2 px-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs sm:text-sm font-medium flex items-center justify-center gap-2 animate-fade-in shadow-sm">
                        <WifiOff size={15} className="text-amber-500 shrink-0" />
                        <span>{t('offline_mode_banner')}</span>
                    </div>
                )}
                <div className={styles.finder}>
                    <label className={styles.finderSearch}><span className="sr-only">{t('ui_search_label')}</span><Search size={18} aria-hidden="true" /><input type="search" placeholder={t('search_placeholder')} value={searchTerm} onChange={onSearchChange} /></label>
                    <label className={styles.finderLocation} data-selected={!!selectedLocation}><span className="sr-only">{ui('location')}</span><MapPin size={17} aria-hidden="true" /><input type="search" list="calendar-published-locations" placeholder={ui('location')} value={selectedLocation} onChange={e => { setSelectedLocation(e.target.value); setSelectedMonth(null); setSelectedDay(null); }} /></label>
                    <datalist id="calendar-published-locations">{locationOptions.map(location => <option key={location} value={location} />)}</datalist>
                    <button type="button" onClick={() => setShowFilters(!showFilters)} className={styles.filterButton} aria-expanded={showFilters} aria-controls="calendar-filters"><Filter size={16} aria-hidden="true" />{ui('filters')}{filterCount > 0 && <small className={styles.filterCount}>{filterCount}</small>}</button>
                </div>
                {/* Expanded controls preserve every existing filter. */}
                <div className={styles.quickRow}>
                    {personal ? <>
                        <div className={styles.periods} role="group" aria-label={t('filter_past_upcoming')}>
                            {['futuros', 'passados', 'todos'].map(value => <button key={value} type="button" aria-pressed={pastEventsFilter === value} onClick={() => { setPastEventsFilter(value); setSelectedMonth(null); setSelectedDay(null); setSelectedYears(null); setQuickPeriod(''); }}>{ui(value === 'futuros' ? 'upcoming' : value === 'passados' ? 'history' : 'allDates')}</button>)}
                        </div>
                        <select className={styles.participationFilter} aria-label={trPersonal('status')} value={participationFilter} onChange={e => { setParticipationFilter(e.target.value); setSelectedMonth(null); setSelectedDay(null); }}><option value="all">{ui('allStates')}</option>{['interested','going','registered'].map(value => <option key={value} value={value}>{trPersonal(value)}</option>)}</select>
                    </> : <>
                        <div className={styles.disciplineChips} role="group" aria-label={t('planning_modality')}>
                            {['', 'BTT', 'Estrada', 'Gravel', 'Granfondo', 'Passeio / Lazer'].map(tag => <button key={tag} type="button" aria-pressed={tag ? selectedTags.length === 1 && selectedTags[0] === tag : selectedTags.length === 0} onClick={() => { setSelectedTags(tag ? [tag] : []); setSelectedMonth(null); setSelectedDay(null); }}>{tag==='Passeio / Lazer'?ui('leisureShort'):tag ? translateTag(tag, language) : ui('allDisciplines')}</button>)}
                        </div>
                        <div className={styles.periods} role="group" aria-label={t('filter_past_upcoming')}>
                            {['', 'weekend', 'month', 'open'].map(period => <button key={period} type="button" aria-pressed={quickPeriod === period} onClick={() => { setSelectedMonth(null); setSelectedDay(null); setQuickPeriod(period); setPastEventsFilter('futuros'); setSelectedYears(null); setMonthFrom(1); setMonthTo(12); }}>{period ? t(period === 'weekend' ? 'planning_weekend' : period === 'open' ? 'planning_open' : 'planning_month') : pastEventsFilter === 'futuros' ? ui('upcoming') : ui('allDates')}</button>)}
                        </div>
                    </>}
                </div>
                {hasFilters && <div className={styles.filterSummary}><button type="button" onClick={clearAllFilters}><X size={13} aria-hidden="true" />{t('filter_clear_all')}</button>{Object.keys(limits).filter(key=>limits[key]!=null).map(key=><span key={key}>{raceText(language,key)} ≤ {limits[key]}</span>)}{selectedType !== 'Todos' && <span>{selectedType === 'Etapas' ? ui('stages') : selectedType === 'Vários Dias' ? ui('multiDay') : t('filter_single_day')}</span>}{selectedDistrito !== 'Todos' && <span>{selectedDistrito}</span>}{selectedLocation && <span>{selectedLocation}</span>}</div>}
                {showFilters && (
                    <div id="calendar-filters" className={styles.filters}>
                        <button className={styles.filterButton} type="button" aria-pressed={comparing} onClick={()=>{setComparing(!comparing);setShowFilters(false);}}>{raceText(language,comparing?"close":"compare")}</button>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 w-full">
                            <label>{t('planning_modality')}<select value={selectedTags.length === 1 ? selectedTags[0] : ''} onChange={e => setSelectedTags(e.target.value ? [e.target.value] : [])}><option value="">{t('planning_all_modalities')}</option>{availableTags.map(tag => <option key={tag} value={tag}>{translateTag(tag, language)}</option>)}</select></label>
                            <label>{t('filter_district')}<select value={selectedDistrito} onChange={e => setSelectedDistrito(e.target.value)}>{uniqueDistritos.map(d => <option key={d} value={d}>{d === 'Todos' ? t('filter_all_districts') : d}</option>)}</select></label>
                            <label>{t('filter_past_upcoming')}<select value={pastEventsFilter} onChange={e => { setPastEventsFilter(e.target.value); setSelectedMonth(null); setSelectedDay(null); setQuickPeriod(''); }}><option value="futuros">{t('filter_upcoming_only')}</option><option value="passados">{t('filter_past_only')}</option><option value="todos">{t('filter_all_events')}</option></select></label>
                            {activeFilters.includes('year') && (
                                <div className="flex flex-col gap-2 col-span-full">
                                    <label className="text-xs text-slate-400 uppercase tracking-wider font-bold ml-1">{t('filter_years')}</label>
                                    <div className="flex gap-2 flex-wrap">
                                        {availableYears.map(y => (
                                            <button
                                                key={y}
                                                onClick={() => onYearToggle(y)}
                                                aria-pressed={selectedYears.includes(y)}
                                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors focus:outline-none cursor-pointer ${selectedYears.includes(y) ? 'bg-brand-soft text-brand border-brand font-bold' : 'bg-soft border-line text-muted hover:bg-slate-200 dark:hover:bg-[#4a433b] hover:text-slate-900 dark:hover:text-slate-300'}`}
                                            >
                                                {y}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {activeFilters.includes('month') && (
                                <>
                                    <div className="flex flex-col gap-2">
                                        <label className="text-xs text-muted uppercase tracking-wider font-bold ml-1">{t('filter_start_month')}</label>
                                        <select
                                            className="w-full h-9 px-3 text-sm rounded-lg border border-line bg-soft text-ink outline-none focus:border-brand transition-colors"
                                            value={monthFrom}
                                            aria-label={t('filter_start_month')}
                                            onChange={(e) => onMonthFromChange({target:{value: parseInt(e.target.value, 10)}})}
                                        >
                                            {monthNames.map((name, idx) => <option key={idx + 1} value={idx + 1}>{name}</option>)}
                                        </select>
                                    </div>

                                    <div className="flex flex-col gap-2">
                                        <label className="text-xs text-muted uppercase tracking-wider font-bold ml-1">{t('filter_end_month')}</label>
                                        <select
                                            className="w-full h-9 px-3 text-sm rounded-lg border border-line bg-soft text-ink outline-none focus:border-brand transition-colors"
                                            value={monthTo}
                                            aria-label={t('filter_end_month')}
                                            onChange={(e) => onMonthToChange({target:{value: parseInt(e.target.value, 10)}})}
                                        >
                                            {monthNames.map((name, idx) => <option key={idx + 1} value={idx + 1}>{name}</option>)}
                                        </select>
                                    </div>
                                </>
                            )}

                            {activeFilters.includes('escalao') && !forceEscalao && (
                                <div className="flex flex-col gap-2 col-span-full">
                                    <div className="flex items-center gap-1 mb-0.5">
                                        <label className="text-xs text-muted uppercase tracking-wider font-bold ml-1 flex items-center">{t('filter_categories')}</label>
                                        <button
                                            onClick={() => setShowEscalaoHelp(true)}
                                            title={t('escalao_modal_desc')}
                                            className="text-brand hover:brightness-110 p-0 -mt-[2px] flex items-center justify-center transition-colors"
                                        >
                                            <svg width="14" height="14" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                                            </svg>
                                        </button>
                                    </div>
                                    <div className="flex gap-2 flex-wrap">
                                        {uniqueEscaloes.map(esc => (
                                            <button
                                                key={esc}
                                                onClick={() => onEscalaoToggle(esc)}
                                                aria-pressed={selectedEscaloes.includes(esc)}
                                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors focus:outline-none ${selectedEscaloes.includes(esc) ? 'bg-brand-soft text-brand border-brand' : 'bg-soft border-line text-muted hover:bg-slate-200 dark:hover:bg-[#4a433b] hover:text-slate-900 dark:hover:text-slate-300'}`}
                                            >
                                                {translateEscalao(esc, language)}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {(activeFilters.includes('escalao')||forceEscalao)&&<div className="col-span-full"><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={includeUnknownCategories} onChange={e=>setIncludeUnknownCategories(e.target.checked)}/>{trustText(language,'includeUnknown')}</label><p className="text-xs text-muted mt-1">{trustText(language,'unknownNote')}</p></div>}
                            {!forceAmbito && (
                                <div className="flex flex-col gap-2">
                                    <label className="text-xs text-muted uppercase tracking-wider font-bold ml-1">{t('filter_scope')}</label>
                                    <select
                                        className="w-full h-9 px-3 text-sm rounded-lg border border-line bg-soft text-ink outline-none focus:border-brand transition-colors"
                                        value={selectedAmbito}
                                        aria-label={t('filter_scope')}
                                        onChange={(e) => setSelectedAmbito(e.target.value)}
                                    >
                                        {uniqueAmbitos.map(opt => (
                                            <option key={opt} value={opt}>
                                                {opt === 'Todos' ? t('filter_all_scopes') : translateAmbito(opt, language)}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            {!forceLicenca && (
                                <div className="flex flex-col gap-2">
                                    <label className="text-xs text-muted uppercase tracking-wider font-bold ml-1">{t('filter_license')}</label>
                                    <select
                                        className="w-full h-9 px-3 text-sm rounded-lg border border-line bg-soft text-ink outline-none focus:border-brand transition-colors"
                                        value={selectedLicenca}
                                        aria-label={t('filter_license')}
                                        onChange={(e) => setSelectedLicenca(e.target.value)}
                                    >
                                        {uniqueLicencas.map(opt => (
                                            <option key={opt} value={opt}>
                                                {opt === 'Todas' ? t('filter_all_licenses') : translateLicenca(opt, language)}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            <div className="flex flex-col gap-2">
                                <label className="text-xs text-muted uppercase tracking-wider font-bold ml-1">{t('filter_event_type')}</label>
                                <select
                                    className="w-full h-9 px-3 text-sm rounded-lg border border-line bg-soft text-ink outline-none focus:border-brand transition-colors"
                                    value={selectedType}
                                    aria-label={t('filter_event_type')}
                                    onChange={(e) => setSelectedType(e.target.value)}
                                >
                                    <option value="Todos">{t('filter_all_types')}</option>
                                    <option value="Etapas">{t('filter_stages')}</option>
                                    <option value="Um Dia">{t('filter_single_day')}</option><option value="Vários Dias">{ui('multiDay')}</option>
                                </select><p className="text-xs text-muted">{ui('formatHint')}</p>
                            </div>


                            {(activeFilters.includes('regiao') || hero) && (
                                <div className="flex flex-col gap-2">
                                    <label className="text-xs text-muted uppercase tracking-wider font-bold ml-1">{t('filter_region')}</label>
                                    <select
                                        className="w-full h-9 px-3 text-sm rounded-lg border border-line bg-soft text-ink outline-none focus:border-brand transition-colors"
                                        value={selectedRegiao}
                                        aria-label={t('filter_region')}
                                        onChange={(e) => setSelectedRegiao(e.target.value)}
                                    >
                                        {uniqueRegioes.map(opt => (
                                            <option key={opt} value={opt}>
                                                {opt === 'Todas' ? t('filter_all_regions') : opt}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}

                        </div>
                        {activeFilters.includes('modalidade') && (
                            <div className="mt-6 pt-5 border-t border-line">
                                <span className="text-xs text-muted uppercase tracking-wider font-bold ml-1 block mb-3">
                                    {t('filter_modalities')}
                                </span>
                                <div className="flex gap-2 flex-wrap">
                                {availableTags.map(tag => (
                                    <button
                                        key={tag}
                                        onClick={() => onTagToggle(tag)}
                                        aria-pressed={selectedTags.includes(tag)}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors focus:outline-none ${selectedTags.includes(tag) ? 'bg-brand-soft text-brand border-brand' : 'bg-soft border-line text-muted hover:bg-slate-200 dark:hover:bg-[#4a433b] hover:text-slate-900 dark:hover:text-slate-300'}`}
                                    >
                                        {translateTag(tag, language)}
                                    </button>
                                ))}
                                </div>
                            </div>
                        )}
                        <RaceLimits events={scopedEvents} today={today} limits={limits} onChange={value=>{setLimits(value);setSelectedMonth(null);setSelectedDay(null);}} language={language}/>
                    </div>
                )}
                {showFilters && <SavedSearches filters={searchFilters} apply={applySearch} defaultPastEventsFilter={defaultPastEventsFilter} />}
            </header>
            {comparing&&<><button className={styles.filterButton} type="button" onClick={()=>{setComparing(false);setCompared([]);}}>{raceText(language,"close")}</button><Comparison events={events.filter(e=>compared.includes(e.id))} remove={removeCompared} today={today} language={language}/></>}
            <div className={styles.calendarWorkspace}>
            <section ref={feedRef} className={styles.calendarFeed} aria-label={pageTitle}>
                <div className={styles.feedHeading}>
                    <div className={styles.monthNavigation}>
                        <button type="button" aria-label={t('ui_previous_month')} onClick={() => browseMonth(previousMonth)}><ChevronLeft size={18} /></button>
                        <h2 ref={monthHeadingRef} tabIndex={-1} aria-live="polite">{monthLabel(calendarMonth)}</h2>
                        <button type="button" aria-label={t('ui_next_month')} onClick={() => browseMonth(nextMonth)}><ChevronRight size={18} /></button>
                        <button type="button" className={styles.todayButton} onClick={() => browseMonth(today.slice(0, 7))}>{ui('today')}</button>
                    </div>
                    <div className={styles.viewSwitch} role="group" aria-label={t('ui_view')}>
                        <button type="button" aria-label={t('ui_list')} aria-pressed={viewMode === 'list'} onClick={() => setViewMode('list')}><List size={16} /><span>{t('ui_list')}</span></button>
                        <button type="button" aria-label={t('ui_calendar')} aria-pressed={viewMode === 'calendar'} onClick={() => setViewMode('calendar')}><Calendar size={16} /><span>{t('ui_calendar')}</span></button>
                    </div>
                    <button type="button" className={styles.mobileFilterButton} aria-label={t('planning_advanced')} aria-expanded={showFilters} aria-controls="calendar-quick-filters calendar-filters" onClick={() => setShowFilters(value => !value)}><Filter size={19} /></button>
                </div>
                <div className={styles.feedSummary}><span role="status"><strong>{filteredEvents.length}</strong> {t(filteredEvents.length === 1 ? 'filter_counter_event' : 'filter_counter_events')}{visibleRegistrationItems.length>0&&' · '+milestoneCount(language,visibleRegistrationItems.length)}</span>
                    {(personal || filterByAgenda || filterByFavorites) && filteredEvents.length > 0 ? <button type="button" onClick={() => { exportEventsToICS(filteredEvents, 'minhas_provas.ics'); trackEvent('ICS_EXPORT'); }}><Download size={14} aria-hidden="true" />{ui('export')}</button> : <button type="button" onClick={() => setShowFilters(value => !value)} aria-expanded={showFilters} aria-controls="calendar-filters"><Filter size={14} aria-hidden="true" />{t('search_save_share')}</button>}
                </div>
                {selectedDay && <div className={styles.daySelection}><span>{new Intl.DateTimeFormat(language, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(selectedDay + 'T12:00:00Z'))}</span><button type="button" onClick={() => setSelectedDay(null)}>{t('ui_clear_day')}<X size={14} /></button></div>}
                {viewMode === 'calendar' && <MonthCalendar expanded showHeader={false} month={calendarMonth} events={matchingEvents} milestones={registrationItems} selectedDay={selectedDay} onDay={chooseDay} onMonth={browseMonth} />}
                {visibleRegistrationItems.length>0&&<section className={styles.registrationDates} aria-label={milestoneText(language,'title')}><h3>{milestoneText(language,'title')}</h3>{visibleRegistrationItems.map(item=><div key={item.id}><CalendarClock size={16} aria-hidden="true"/><span><strong>{milestoneLabel(language,item)}</strong><span>{item.event?<Link href={eventPath(item.event)}>{item.title}</Link>:item.title}</span></span><time dateTime={item.day}>{new Intl.DateTimeFormat(language,{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(item.day+'T12:00:00Z'))}{item.time&&' · '+item.time}</time></div>)}</section>}
                <FavoriteChanges events={events} favorites={favorites} ready={Array.isArray(fetchedEvents) && !error && !isOffline} onSelect={setSelectedEvent} />
                {filterByFavorites && <FavoriteSubscription />}
                {(filterByAgenda || filterByFavorites) && !isInitialLoading && <AgendaOverview mode={filterByAgenda ? "agenda" : "favorites"} events={events.filter(event => filterByAgenda ? isMarked(event.id, 'event', event._allIds || []) : favorites.includes(event.id) || event._allIds?.some(id => favorites.includes(id)))} onSelect={setSelectedEvent} />}
                {isInitialLoading && (
                    <div className="flex flex-col items-center justify-center py-16 text-slate-400">
                        <div className="w-8 h-8 border-4 border-line border-t-brand rounded-full animate-spin mb-4"></div>
                        <p>{t('action_loading_events')}</p>
                    </div>
                )}

                {!isInitialLoading && error && events.length === 0 && (
                    <div className={styles.empty} role="alert">
                        <AlertTriangle size={28} aria-hidden="true" />
                        <h3>{t('error_occurred')}</h3>
                        <p>{t('events_load_error')}</p>
                        <button
                            onClick={() => mutate()}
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
                                {personal && !scopedEvents.length && personalFilter === 'all' ? trPersonal('empty') : personal && personalFilter === 'calendar' && !scopedEvents.length ? trPersonal('calendarEmpty') : t('filter_no_events')}
                            </p>
                            {personal && !scopedEvents.length && personalFilter === 'all' ? <Link href="/" className={styles.primaryButton}>{t('page_favorites_explore_btn')}</Link> : <button type="button" onClick={clearAllFilters} className={styles.filterButton}><X size={14} />{t('filter_clear_all')}</button>}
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

                {!isInitialLoading && filteredEvents.length > 0 && (viewMode === 'list' || selectedDay) && (
                    <>
                        <div className={styles.eventList}>
                            {groupEventsByDate(filteredEvents.slice(0, visibleCount)).map((group, idx, groups) => {
                                const currentMY = getMonthYearInfo(group[0]);
                                const prevMY = idx > 0 ? getMonthYearInfo(groups[idx - 1][0]) : null;
                                const isNewMonth = !prevMY || currentMY.key !== prevMY.key;
                                const monthHeading = currentMY.key === 'unknown' ? t('planning_date_unconfirmed') : isNewMonth ? formatMonthHeading(currentMY.year, currentMY.monthIdx, language) : '';
                                const { day, month, singleDay, start, end } = currentMY;
                                const dateLabel = start ? formatCalendarDateRange(start, end, language) : currentMY.precision==='month'?`${monthHeading||formatMonthHeading(currentMY.year,currentMY.monthIdx,language)} ${currentMY.year} · ${t('planning_date_unconfirmed')}`:t('planning_date_unconfirmed');
                                return <Fragment key={group[0].id}>
                                    {isNewMonth && currentMY.key === 'unknown' && <div className={styles.monthHeading}><h2>{monthHeading}</h2></div>}
                                    <section className={styles.dateGroup} aria-label={dateLabel}>
                                        <div className={styles.groupDateColumn}>
                                        <div className={styles.date} data-cross-month={month.includes('/')}>
                                            <div className={`${styles.dateDay} ${start && !singleDay ? styles.dateRange : ''}`}>
                                                {start && !singleDay ? <>
                                                    <span className="sr-only">{dateLabel}</span>
                                                    {[start, end].map((date, dateIndex) => <Fragment key={date}>
                                                        {dateIndex > 0 && <span className={styles.dateConnector} aria-hidden="true" />}
                                                        <time dateTime={date} aria-hidden="true">
                                                            {Number(date.slice(8))}
                                                            {month.includes('/') && <small className={styles.dateEndpointMonth}>{new Intl.DateTimeFormat(language, { month: 'short', timeZone: 'UTC' }).format(new Date(date + 'T00:00:00Z'))}</small>}
                                                        </time>
                                                    </Fragment>)}
                                                </> : day}
                                                {singleDay && start && <small className={styles.weekday}>{new Intl.DateTimeFormat(language, { weekday: 'short', timeZone: 'UTC' }).format(new Date(start + 'T00:00:00Z'))}</small>}
                                            </div>
                                        </div>


                                        </div>
                                        <div className={styles.groupEvents}>
                                            {group.map(event => {
                                const rawDate = event.date || '';
                                const isStage = isStageRace(event);
                                const discipline = getEventDiscipline(event);
                                const sportLabel=eventLabel(event,discipline,language);

                                const allIds = [event.id, ...(event._allIds || [])];
                                const isEventMarked = isMarked(event.id, 'event', allIds);
                                const dateConflict = getDateConflict(event);
                                const isEventFavorited = !!collection.statusFor(event);

                                const displayTitle = formatEventTitle(event.title);
                                const location = formatEventLocation(event) || t('summary_location_tbd');

                                                return (
                                    <div
                                        key={event.id} className={styles.eventCard}
                                        data-state={isCancelled(event) ? 'cancelled' : isEventMarked ? 'marked' : dateConflict.hasConflict ? 'conflict' : isEventFavorited ? 'favorite' : undefined}
                                    >
                                    <div className={styles.eventMain}>
                                        <div className="flex flex-col justify-center min-w-0 flex-1">
                                            <div className={styles.eventHeadingRow}>
                                                <h3>
                                                    <Link prefetch={false} href={eventPath(event)} className={styles.eventTitle} onClick={() => { rememberReturn(); trackEvent('EVENT_OPEN', { targetId: event.id }); }}>{displayTitle}</Link>
                                                </h3>
                                                {(selectedEscaloes.length>0||forceEscalao)&&<EventTrust event={event} compact/>}
                                            </div>
                                            <div className={styles.eventMeta}>
                                                <span className="flex items-center flex-wrap">
                                                    <MapPin size={12} className="shrink-0 mr-1" />
                                                    <span>{location}</span>
                                                </span>
                                                {sportLabel ? <span className={styles.sportLabel} data-sport={getRaceTypeFamily(discipline)}>{sportLabel}</span> :
                                                    <span>{conciseEscaloes(event.escaloes).map(esc => translateEscalao(esc, language)).join(' • ')}</span>}
                                            </div>
                                            <RaceFacts event={event} language={language} today={today}/>
                                        </div>
                                    </div>

                                    <div className={styles.eventBadges}>
                                            {currentMY.precision === 'month' && <span>{trPersonal('dayPending')}</span>}
                                            {start && start.slice(0,7) < calendarMonth && <span>{trPersonal('continued')}</span>}
                                            {automaticFavorites.some(id => allIds.includes(id)) && !manualFavorites.some(id => allIds.includes(id)) &&
                                                <span title={trPersonal('autoFavoriteHelp')}>{trPersonal('autoFavorite')}</span>}
                                            <RegistrationBadge collection={collection} event={event} isCancelled={isCancelled(event)} />
                                            {isCancelled(event) && <span className={styles.cancelledBadge}><AlertTriangle size={12} />{t('planning_cancelled')}</span>}
                                            {isEventMarked && (
                                                <span className={styles.eventStatus}>
                                                    <Check size={13} /> {trPersonal('google')}
                                                </span>
                                            )}
                                            {dateConflict.hasConflict && (
                                                <span
                                                    className={`${styles.eventStatus} ${styles.eventConflict}`}
                                                    title={dateConflict.conflictingTitle || t('card_conflict_tooltip')}
                                                >
                                                    <AlertTriangle size={13} /> {t('card_same_day')}{dateConflict.conflictingTitle && ' · '+dateConflict.conflictingTitle}
                                                </span>
                                            )}
                                            {/* Main Scope / Âmbito (Ignora "Outro / A Definir") */}
                                            {(() => {
                                                const rawAmbito = event.ambito?.trim();
                                                const isGenericAmbito = !rawAmbito || rawAmbito.toLowerCase().includes('definir') || rawAmbito.toLowerCase() === 'outro';

                                                if (!isGenericAmbito) {
                                                    let displayAmbito = rawAmbito;
                                                    if (rawAmbito === 'Taça de Portugal') displayAmbito = t('badge_cup');
                                                    else if (/^campeonatos? naciona/i.test(rawAmbito)) displayAmbito = t('badge_national');
                                                    else if (rawAmbito === 'Nacional') displayAmbito = translateAmbito(rawAmbito, language);
                                                    else if (rawAmbito === 'Prova Aberta') displayAmbito = t('card_open_race');
                                                    else if (rawAmbito === 'Internacional') displayAmbito = t('badge_uci');
                                                    else if (rawAmbito === 'Regional') displayAmbito = t('nav_regionals');

                                                    return (
                                                        <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider shrink-0 ${
                                                            rawAmbito === 'Taça de Portugal'
                                                                ? 'bg-brand-soft text-brand border border-brand'
                                                                : rawAmbito === 'Nacional' || rawAmbito.includes('Nacional')
                                                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                                                                : rawAmbito === 'Prova Aberta'
                                                                ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-500/30'
                                                                : rawAmbito === 'Internacional' || rawAmbito.includes('UCI')
                                                                ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border border-sky-500/30'
                                                                : 'bg-slate-500/15 text-ink border border-slate-500/30'
                                                        }`}>
                                                            {displayAmbito}
                                                        </span>
                                                    );
                                                }

                                                // Se não tem âmbito válido, mostra licença relevante se existir (ex: Competição)
                                                if (event.licenca && event.licenca !== 'CPT / Lazer') {
                                                    const displayLicenca = event.licenca === 'Competição' ? t('escalao_license_competition') : event.licenca;
                                                    return (
                                                        <span className="px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-purple-500/15 text-purple-600 dark:text-purple-400 border border-purple-500/30 shrink-0">
                                                            {displayLicenca}
                                                        </span>
                                                    );
                                                }

                                                return null;
                                            })()}

                                            {/* Prova por Etapas */}
                                            {isStage && (
                                                <span className={styles.stageBadge}>
                                                    <Route size={12} aria-hidden="true" />{ui('stages')}
                                                </span>
                                            )}
                                    </div>
                                    <div className={styles.eventActions}>{comparing&&<input className="w-5 h-5 cursor-pointer" type="checkbox" aria-label={raceText(language,"compare")+" · "+event.title} checked={compared.includes(event.id)} disabled={!compared.includes(event.id)&&compared.length>=4} onChange={e=>e.target.checked?setCompared([...compared,event.id]):removeCompared(event.id)}/>}<Link prefetch={false} href={eventPath(event)} onClick={rememberReturn} className={styles.eventDetailsLink} aria-label={ui('details') + ': ' + event.title} title={ui('details')}><ArrowRight size={17} aria-hidden="true" /></Link>
                                    <GoogleCalendarAction event={event} inCalendar={isEventMarked} collection={collection} />
                                    <EventParticipation event={event} collection={collection} /></div>
                                </div>

                                                );
                                            })}
                                        </div>
                                    </section>
                                </Fragment>;
                            })}
                        </div>

                        {filteredEvents.length > visibleCount && (
                            <div className="flex justify-center py-6">
                                <button type="button" className={styles.filterButton} onClick={() => setVisibleCount(count => count + 100)}>{t('planning_load_more')}</button>
                            </div>
                        )}
                    </>
                )}
                {!isInitialLoading && (!error || events.length > 0) && (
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
            </div>
            {personal && <>                <details className={styles.personalOptions}><summary>{trPersonal('options')}</summary>
                    <FavoriteEditionControls preferences={editionPreferences} isSignedIn={isSignedIn} />
                    <FavoriteChangeControls /><FavoriteSubscription />
                    {isSignedIn&&<RegistrationReminderSettings />}
                    {!isInitialLoading && scopedEvents.length > 0 && <AgendaOverview events={scopedEvents} onSelect={setSelectedEvent} />}
                </details></>}
            {showEscalaoHelp && (
                <div role="dialog" aria-modal="true" aria-label={t('escalao_modal_title')} className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[1100] flex items-center justify-center p-4" onClick={() => setShowEscalaoHelp(false)}>
                    <div className="relative w-full max-w-[500px] bg-surface rounded-xl shadow-2xl border border-line flex flex-col max-h-[90vh] text-ink transition-colors duration-200" onClick={(e) => e.stopPropagation()}>
                        <button className="absolute top-4 right-4 text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 z-10 p-1 cursor-pointer" onClick={() => setShowEscalaoHelp(false)} aria-label={t('action_close')}><X size={20} aria-hidden="true" /></button>
                        <div className="overflow-y-auto flex-1 p-0 rounded-xl">
                            <EscalaoAssistant embedded onApply={(esc) => {
                                if (!selectedEscaloes.includes(esc)) {
                                    setSelectedEscaloes([...selectedEscaloes, esc]);
                                }
                                setShowEscalaoHelp(false);
                            }} />
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

