"use client";
import { calendarAfterWrite } from "../utils/calendarEntries";
import useSWR from 'swr';
import { useUser } from '@/app/components/SessionProvider';
import { useMemo, useCallback, useEffect } from 'react';
import { useOnline, useStoredString, writeStored } from './useBrowserState';
import {calendarMarked} from '../utils/registrationReminders';
import {calendarKey,fetchCalendar} from '../utils/calendarConnection';

const EMPTY_ENTRIES={};
export function useCalendarEvents() {
    const { isSignedIn, user } = useUser();
    const userId = isSignedIn && user?.calendarConnected ? user.id : null;
    const cacheKey = userId ? `cycling_agenda_${userId}` : null;

    const { data: remoteData, error, mutate, isLoading } = useSWR(
        calendarKey(userId),
        fetchCalendar,
        {
            revalidateOnFocus: true,
            revalidateOnReconnect: true,
            dedupingInterval: 120000, focusThrottleInterval: 300000, refreshInterval: 900000,
            shouldRetryOnError: false
        }
    );

    const online = useOnline();
    const confirmCalendarWrite = useCallback(change =>
        mutate(current => {
            if(change.calendar&&change.calendar!==current?.calendar){
                try{sessionStorage.removeItem('cc_agenda_cursor_'+userId);}catch{}
            }
            return calendarAfterWrite(current,change);
        }, { revalidate:false }), [mutate,userId]);
    useEffect(() => {
        const refresh = () => { void mutate(); };
        window.addEventListener('cycling-calendar-updated', refresh);
        return () => window.removeEventListener('cycling-calendar-updated', refresh);
    }, [mutate]);
    const cached = useStoredString(cacheKey || 'cycling_agenda_guest', '{}');
    useEffect(() => {
        if (cacheKey && remoteData?.success) writeStored(cacheKey, JSON.stringify(remoteData));
    }, [cacheKey, remoteData]);
    const data = useMemo(() => {
        if (!userId) return { markedEventIds: [], markedDates: {} };
        if (remoteData?.success) return remoteData;
        if (isLoading || !online || error) {
            try {
                const prior = JSON.parse(cached);
                if (prior?.success && Array.isArray(prior.markedEventIds)) return prior;
            } catch {}
        }
        return remoteData || { markedEventIds: [], markedDates: {} };
    }, [remoteData, userId, online, cached, error, isLoading]);

    const markedSet = useMemo(() => {
        return new Set(data?.markedEventIds || []);
    }, [data?.markedEventIds]);

    const markedDates = useMemo(() => {
        return data?.markedDates || {};
    }, [data?.markedDates]);

    const isMarked = useCallback((eventId, target = 'event', allIds = []) => {
        if (!isSignedIn || !eventId) return false;

        return calendarMarked(markedSet,String(eventId),target,allIds||[]);
    }, [isSignedIn, markedSet]);

    const markedEntries = data?.markedEntries || EMPTY_ENTRIES;
    const getCalendarEntry = (eventId, allIds = []) => remoteData?.success ? (markedEntries[eventId] || allIds.map(id => markedEntries[id]).find(Boolean) || null) : null;

    return {
        isSignedIn,
        markedSet,
        markedDates,
        markedEntries,
        isMarked,
        getCalendarEntry,
        refreshCalendar: mutate,
        confirmCalendarWrite,
        isLoading,
        error
    };
}
