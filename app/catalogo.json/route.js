import {publicDownload} from '../lib/catalogueDownload';

export const dynamic='force-static';
export const revalidate=1800;
export async function GET(){
    return Response.json(await publicDownload(),{headers:{'X-Robots-Tag':'noindex'}});
}
