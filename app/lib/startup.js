// Synchronous, local preferences only. No account data enters the shared HTML.
export function startCalendar(win,doc){
    const root=doc.documentElement;
    let settings={};
    try { settings=JSON.parse(win.localStorage.getItem('cycling-calendar-settings'))?.state||{}; } catch {}
    const languages=['pt','en','es','fr'];
    const device=(win.navigator.language||'').toLowerCase().split('-')[0];
    const language=languages.includes(settings.language)?settings.language:languages.includes(device)?device:'en';
    root.lang=language;
    const url=new URL(win.location.href);
    const page=['/agenda','/favoritos'].includes(settings.defaultPage)?'/minhas-provas':settings.defaultPage;
    const pages=['/minhas-provas','/nacionais','/internacionais','/regionais','/tacas','/lazer'];
    const redirect=url.pathname==='/' && !url.search && !url.hash && pages.includes(page);
    if(language!=='pt'||url.searchParams.has('filters')||redirect||settings.hiddenTabs?.length||settings.tabsOrder?.length){
        root.dataset.ccBoot='pending';
        // Never hide the actual HTML indefinitely if a bundle fails.
        win.setTimeout(()=>{delete root.dataset.ccBoot;},5000);
    }
    if(redirect){
        try {
            if(!win.sessionStorage.getItem('initial_home_redirect_done')){
                win.sessionStorage.setItem('initial_home_redirect_done','true');
                win.location.replace(page);
            }
        } catch { /* Blocked storage must never cause a redirect loop. */ }
    }
}
export const startupScript='('+startCalendar.toString()+')(window,document);';
