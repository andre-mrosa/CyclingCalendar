import TacasClient from './TacasClient';
import { getPublicSeason } from '../lib/getPublicCalendarEvents';

export const revalidate = 1800;

export default async function TacasPage() {
    const {events,availableYears,initialIndex} = await getPublicSeason();
    return <TacasClient initialEvents={events} initialIndex={initialIndex} archiveYears={availableYears} />;
}
