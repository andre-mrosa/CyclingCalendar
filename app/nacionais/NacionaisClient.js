"use client";

import CalendarView from '../components/CalendarView';
import { useTranslation } from '../i18n/useTranslation';

export default function NacionaisClient({ initialEvents, initialIndex, archiveYears }) {
    const { t } = useTranslation();
    return (
        <CalendarView 
            pageTitle={t('page_nationals_title')} 
            pageSubtitle={t('page_nationals_subtitle')}
            forceAmbito="Campeonato Nacional"
            activeFilters={['search', 'year', 'month', 'escalao', 'distrito', 'modalidade']}
            initialEvents={initialEvents} initialIndex={initialIndex} archiveYears={archiveYears}
        />
    );
}
