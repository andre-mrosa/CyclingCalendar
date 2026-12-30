import Link from 'next/link';
import {getDiscoveryEvents} from '../lib/getPublicCalendarEvents';
import {DISCIPLINES,REGIONS,availableCollections,collectionPath} from '../lib/eventDiscovery';
import {availableMonths} from '../lib/calendarMonths';
import {pageMetadata} from '../lib/seo';
export const revalidate=21600;
export const metadata=pageMetadata('/calendarios','Ciclismo por modalidade e mês | Cycling Calendar','Explora o calendário de ciclismo por mês, modalidade e classificação regional. Consulta datas, escalões disponíveis e ligações às fontes de cada prova.');
export default async function Page(){
    const events=await getDiscoveryEvents();
    const groups=[['Por modalidade','modalidades',availableCollections(events,DISCIPLINES)],['Por classificação regional','regioes',availableCollections(events,REGIONS)],['Por mês','meses',availableMonths(events)]];
    return <article className="max-w-5xl mx-auto px-4 py-8">
        <h1 className="text-3xl font-bold tracking-tight">Explorar calendários</h1>
        <p className="mt-3 text-sm text-muted">Escolhe a modalidade, a classificação regional ou o mês. Os totais incluem o arquivo.</p>
        {groups.map(([title,kind,items])=><section key={kind} className="mt-8">
            <h2 className="text-xl font-semibold">{title}</h2>
            {kind==='regioes' && <p className="mt-2 text-sm text-muted">A associação indicada pela fonte pode diferir do local da prova.</p>}
            <ul className="mt-4 grid sm:grid-cols-2 lg:grid-cols-3 gap-2">{items.map(item=><li key={item.slug}>
                <Link prefetch={false} className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface px-4 py-3 text-brand hover:border-brand" href={collectionPath(kind,item)}>
                    {item.name}<span className="text-muted text-sm tabular-nums">{events.filter(item.match).length}</span>
                </Link>
            </li>)}</ul>
            {!items.length&&<p className="mt-3 text-muted">Sem registos disponíveis nesta seleção.</p>}
        </section>)}
    </article>;
}
