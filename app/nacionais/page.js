import NacionaisClient from './NacionaisClient';
import { getPublicSeason } from '../lib/getPublicCalendarEvents';

export const revalidate = 1800;

export default async function NacionaisPage() {
    const {events,availableYears} = await getPublicSeason();
    return <NacionaisClient initialEvents={events} archiveYears={availableYears} />;
}
