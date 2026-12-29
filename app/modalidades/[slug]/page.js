import DiscoveryCollection, { collectionParams, loadCollection, collectionMetadata } from '../../components/DiscoveryCollection';
export const revalidate = 21600;
export function generateStaticParams() { return collectionParams('modalidades'); }
export async function generateMetadata({ params }) {
    return collectionMetadata(await loadCollection('modalidades', params));
}
export default async function Page({ params }) {
    return <DiscoveryCollection data={await loadCollection('modalidades', params)} />;
}
