import TacasClient from './TacasClient';
import { getPublicSeason } from '../lib/getPublicCalendarEvents';

export const revalidate = 300;

export default async function TacasPage() {
    const {events,availableYears} = await getPublicSeason();
    return <TacasClient initialEvents={events} archiveYears={availableYears} />;
}
