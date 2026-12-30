import TacasClient from './TacasClient';
import { getPublicSeason } from '../lib/getPublicCalendarEvents';

export const revalidate = 1800;

export default async function TacasPage() {
    const {events,availableYears} = await getPublicSeason();
    return <TacasClient initialEvents={events} archiveYears={availableYears} />;
}
