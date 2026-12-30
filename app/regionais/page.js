import RegionaisClient from './RegionaisClient';
import { getPublicSeason } from '../lib/getPublicCalendarEvents';

export const revalidate = 1800;

export default async function RegionaisPage() {
    const {events,availableYears,initialIndex} = await getPublicSeason();
    return <RegionaisClient initialEvents={events} initialIndex={initialIndex} archiveYears={availableYears} />;
}
