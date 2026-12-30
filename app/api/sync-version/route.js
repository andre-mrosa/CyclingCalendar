import {publicVersion} from '../../lib/catalogueDownload';

export const dynamic='force-static';
export const revalidate=1800;
export async function GET(){
    return Response.json({...await publicVersion(),appVersion:process.env.NEXT_PUBLIC_APP_VERSION});
}
