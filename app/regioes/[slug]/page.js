import DiscoveryCollection, { collectionParams, loadCollection, collectionMetadata } from '../../components/DiscoveryCollection';
export const revalidate = 21600;
export function generateStaticParams() { return collectionParams('regioes'); }
export async function generateMetadata({ params }) {
    return collectionMetadata(await loadCollection('regioes', params));
}
export default async function Page({ params }) {
    return <DiscoveryCollection data={await loadCollection('regioes', params)} />;
}
