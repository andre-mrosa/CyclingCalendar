import DiscoveryCollection, { collectionParams, loadCollection, collectionMetadata } from '../../components/DiscoveryCollection';
export const revalidate = 21600;
export function generateStaticParams() { return collectionParams('meses'); }
export async function generateMetadata({ params }) {
    return collectionMetadata(await loadCollection('meses', params));
}
export default async function Page({ params }) {
    return <DiscoveryCollection data={await loadCollection('meses', params)} />;
}
