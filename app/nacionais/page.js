import NacionaisClient from './NacionaisClient';
import { getPublicSeason } from '../lib/getPublicCalendarEvents';

export const revalidate = 1800;

export default async function NacionaisPage() {
    const {events,availableYears,initialIndex} = await getPublicSeason();
    return <NacionaisClient initialEvents={events} initialIndex={initialIndex} archiveYears={availableYears} />;
}
