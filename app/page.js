import HomeClient from './HomeClient';
import { SITE_URL, PUBLIC_PAGES, pageMetadata, jsonLd, itemListStructuredData, filterUpcomingEvents } from './lib/seo';
import { getPublicSeason } from './lib/getPublicCalendarEvents';
import SeoOverviewSection from './components/SeoOverviewSection';
import { packCalendarEvents } from './lib/calendarPayload';
import { mergeEvents } from './utils/mergeEvents';
export const revalidate = 1800;
export const metadata = pageMetadata(...PUBLIC_PAGES[0]);
export default async function HomePage() {
    const {events:initialEvents,availableYears} = await getPublicSeason();
    const editions = mergeEvents(initialEvents);
    const upcomingEvents = filterUpcomingEvents(editions, 40);
    const websiteSchema = { '@context': 'https://schema.org', '@type': 'WebSite',
        name: 'Cycling Calendar', alternateName: 'Cycling Calendar Portugal',
        publisher: { '@type': 'Organization', name: 'Cycling Calendar', url: SITE_URL + '/', logo: SITE_URL + '/icon-512x512.png' },
        url: SITE_URL + '/', inLanguage: 'pt-PT', description: PUBLIC_PAGES[0][2] };
    return <>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(websiteSchema) }} />
        {upcomingEvents.length > 0 && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(itemListStructuredData(upcomingEvents, 'Próximas provas no calendário')) }} />}
        <HomeClient archiveYears={availableYears} initialCatalogue={packCalendarEvents(initialEvents)} />
        <SeoOverviewSection events={editions} />
    </>;
}
