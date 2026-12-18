import { SITE_URL } from './lib/seo';
import { getPublicCalendarEventsFresh, getSitemapPublication } from './lib/getPublicCalendarEvents';
import { sitemapPaths } from './lib/publicCatalogue';
import { mergeEvents } from './utils/mergeEvents';
import { lisbonWallClock } from './utils/planning';

export const revalidate = 900;

export default async function sitemap() {
    const saved = await getSitemapPublication();
    const paths = saved?.month === lisbonWallClock().slice(0,7)
        ? saved.paths : sitemapPaths(mergeEvents(await getPublicCalendarEventsFresh()));
    return paths.map(path => ({ url: SITE_URL + path }));
}
