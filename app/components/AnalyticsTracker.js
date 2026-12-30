'use client';
import {readConsent} from '../utils/consentRequest';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { normalizeAnalyticsPath } from '../lib/analyticsAggregate';

const CHOICE_EVENT = 'cc-analytics-choice';

export function trackEvent(type, data = {}) {
    if (typeof window !== 'undefined' && typeof window.__trackCCEvent === 'function') {
        window.__trackCCEvent(type, data);
    }
}

export default function AnalyticsTracker() {
    const pathname = usePathname();
    const [choice, setChoice] = useState('pending');

    useEffect(() => {
        let active = true;
        let changedAfterLoad = false;
        const onChoice = event => { changedAfterLoad = true; setChoice(event.detail?.choice || 'rejected'); };
        window.addEventListener(CHOICE_EVENT, onChoice);
        readConsent()
            .then(data => { if (active && !changedAfterLoad) setChoice(data.choice || 'rejected'); })
            .catch(() => { if (active && !changedAfterLoad) setChoice('rejected'); });
        return () => { active = false; window.removeEventListener(CHOICE_EVENT, onChoice); };
    }, []);

    useEffect(() => {
        if (choice !== 'accepted' || !normalizeAnalyticsPath(pathname) || navigator.doNotTrack === '1' || window.doNotTrack === '1') return;

        try {
            if (localStorage.getItem('cc_admin_device') === 'true' || document.cookie.includes('cc_admin_device=1')) return;
        } catch { /* If the admin exclusion marker cannot be checked, leave tracking off. */ return; }

        let queue=[],timer;
        const flush=()=>{
            clearTimeout(timer);
            if(!queue.length)return;
            const batch=queue;
            queue=[];
            fetch('/api/analytics/track',{
                method:'POST',headers:{'Content-Type':'application/json'},
                body:JSON.stringify({batch}),keepalive:true
            }).catch(()=>{});
        };
        const send=(type,extra={})=>{
            const payload={type,path:normalizeAnalyticsPath(pathname)};
            if(type==='EVENT_OPEN'&&typeof extra.targetId==='string')payload.targetId=extra.targetId.slice(0,181);
            queue.push(payload);
            if(queue.length>=8)flush();
            else if(queue.length===1)timer=setTimeout(flush,1500);
        };
        const hidden=()=>{if(document.visibilityState==='hidden')flush();};
        const cancel=event=>{if(event.detail?.choice!=='accepted')queue=[];};
        window.addEventListener(CHOICE_EVENT,cancel);
        window.addEventListener('pagehide',flush);
        document.addEventListener('visibilitychange',hidden);
        const handler = (type, extra) => send(type, extra);
        window.__trackCCEvent = handler;
        if (!window.__ccAnalyticsSessionStarted) {
            window.__ccAnalyticsSessionStarted = true;
            send('SESSION_START');
        }
        if (window.__ccAnalyticsLastPageView !== pathname) {
            window.__ccAnalyticsLastPageView = pathname;
            send('PAGE_VIEW');
        }

        return () => {
            window.removeEventListener(CHOICE_EVENT,cancel);
            window.removeEventListener('pagehide',flush);
            document.removeEventListener('visibilitychange',hidden);
            flush();
            if (window.__trackCCEvent === handler) delete window.__trackCCEvent;
        };
    }, [choice, pathname]);

    return null;
}
