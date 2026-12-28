import { notFound, permanentRedirect } from 'next/navigation';
import { cache } from 'react';
import { getPublicEvent, getUpcomingCatalogue } from '../../lib/getPublicCalendarEvents';
import { eventIdFromSlug, eventPath } from '../../lib/eventDiscovery';
import { SITE_URL, pageMetadata, eventMetaTitle, eventDescription, eventPageStructuredData, jsonLd } from '../../lib/seo';
import EventDetail from '../../components/EventDetail';
import { upcomingRelatedEvents, withCalendarAliases } from '../../utils/calendarInterface';
import { lisbonWallClock } from '../../utils/planning';
import { editionReference } from '../../lib/editionReferences';
export const revalidate = 900;
const readUpcoming = cache(getUpcomingCatalogue);
export function generateStaticParams() { return []; }
async function resolveEvent(params) {
    const { slug } = await params;
    const id = eventIdFromSlug(slug);
    const event = id && await getPublicEvent(id);
    if (!event) notFound();
    if (eventPath(event) !== '/provas/' + slug) permanentRedirect(eventPath(event));
    const catalogue = await readUpcoming();
    return withCalendarAliases(event, catalogue);
}
export async function generateMetadata({ params }) {
    const event = await resolveEvent(params);
    // Keep source links usable while pointing crawlers to the edition listed in the sitemap.
    const primary = (await readUpcoming()).find(row => row._allIds?.includes(event.id));
    return pageMetadata(eventPath(primary || event), eventMetaTitle(event), eventDescription(event));
}
export default async function EventPage({ params }) {
    const event = await resolveEvent(params);
    const breadcrumb = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Calendário', item: SITE_URL + '/' },
        { '@type': 'ListItem', position: 2, name: event.title, item: SITE_URL + eventPath(event) },
    ] };
    const catalogue = await readUpcoming();
    const related = upcomingRelatedEvents(event, catalogue, lisbonWallClock().slice(0, 10));
    return <>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(eventPageStructuredData(event)) }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumb) }} />
        <EventDetail event={JSON.parse(JSON.stringify({...event,officialReference:editionReference(event)}))} related={JSON.parse(JSON.stringify(related))} />
    </>;
}
