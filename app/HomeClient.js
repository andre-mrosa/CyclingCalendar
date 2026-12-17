'use client';

import { useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useSettingsStore } from './store/useSettingsStore';
import { useTranslation } from './i18n/useTranslation';
import CalendarView from './components/CalendarView';
import { unpackCalendarEvents } from './lib/calendarPayload';

export default function Home({ initialCatalogue, archiveYears }) {
    const initialEvents = useMemo(() => unpackCalendarEvents(initialCatalogue), [initialCatalogue]);
    const { t } = useTranslation();
    const router = useRouter();
    const { defaultPage } = useSettingsStore();
    useEffect(() => {
        if (typeof window !== 'undefined') {
            const hasRedirected = sessionStorage.getItem('initial_home_redirect_done');
            if (!new URLSearchParams(window.location.search).has('filters') && !new URLSearchParams(window.location.search).has('event') && !hasRedirected && defaultPage && defaultPage !== '/') {
                sessionStorage.setItem('initial_home_redirect_done', 'true');
                router.replace(defaultPage);
            }
        }
    }, [defaultPage, router]);

    return (
        <CalendarView
            hero={true}
            pageTitle={t('page_home_title')}
            pageSubtitle={t('page_home_subtitle')}
            activeFilters={['search', 'year', 'month', 'escalao', 'distrito']}
            initialEvents={initialEvents} archiveYears={archiveYears}
        />
    );
}
