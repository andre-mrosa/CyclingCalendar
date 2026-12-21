export function returnPath(path,origin) {
    if(typeof path!=='string' || path.length>2048 || !path.startsWith('/') || path.startsWith('//')) return '/';
    try {
        const url=new URL(path,origin);
        if(url.origin!==origin || url.pathname.startsWith('//') || /^\/(?:api|sign-in|sign-up)(?:\/|$)/.test(url.pathname)) return '/';
        return url.pathname+url.search+url.hash;
    } catch {return '/';}
}
