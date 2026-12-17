import LazerClient from './LazerClient';
import { getPublicSeason } from '../lib/getPublicCalendarEvents';

export const revalidate = 300;

export default async function LazerPage() {
    const {events,availableYears} = await getPublicSeason();
    return <LazerClient initialEvents={events} archiveYears={availableYears} />;
}
