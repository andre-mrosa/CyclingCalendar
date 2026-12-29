import { notFound } from 'next/navigation';
import DiscoveryCollection, { loadCollection, collectionMetadata } from '../../../components/DiscoveryCollection';

export const dynamic = 'force-dynamic';
async function filtered({params, searchParams}) {
    const {kind} = await params;
    if (!['modalidades','regioes','meses'].includes(kind)) notFound();
    return loadCollection(kind, params, searchParams);
}
export async function generateMetadata(props) {
    return collectionMetadata(await filtered(props));
}
export default async function Page(props) {
    return <DiscoveryCollection data={await filtered(props)} />;
}
