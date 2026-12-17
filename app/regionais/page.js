import RegionaisClient from './RegionaisClient';
import { getPublicSeason } from '../lib/getPublicCalendarEvents';

export const revalidate = 300;

export default async function RegionaisPage() {
    const {events,availableYears} = await getPublicSeason();
    return <RegionaisClient initialEvents={events} archiveYears={availableYears} />;
}
