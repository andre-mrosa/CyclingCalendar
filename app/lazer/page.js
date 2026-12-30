import LazerClient from './LazerClient';
import { getPublicSeason } from '../lib/getPublicCalendarEvents';

export const revalidate = 1800;

export default async function LazerPage() {
    const {events,availableYears,initialIndex} = await getPublicSeason();
    return <LazerClient initialEvents={events} initialIndex={initialIndex} archiveYears={availableYears} />;
}
