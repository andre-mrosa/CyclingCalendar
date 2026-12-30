'use client';

import { useMemo } from 'react';
import { useTranslation } from './i18n/useTranslation';
import CalendarView from './components/CalendarView';
import { unpackCalendarEvents } from './lib/calendarPayload';

export default function Home({ initialCatalogue, initialIndex, archiveYears }) {
    const initialEvents = useMemo(() => unpackCalendarEvents(initialCatalogue), [initialCatalogue]);
    const { t } = useTranslation();

    return (
        <CalendarView
            hero={true}
            pageTitle={t('page_home_title')}
            pageSubtitle={t('page_home_subtitle')}
            activeFilters={['search', 'year', 'month', 'escalao', 'distrito']}
            initialEvents={initialEvents} initialIndex={initialIndex} archiveYears={archiveYears}
        />
    );
}
