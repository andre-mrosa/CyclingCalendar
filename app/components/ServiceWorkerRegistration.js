'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useTranslation } from '../i18n/useTranslation';
import {catalogue} from '../utils/browserCatalogue';
import { startAppUpdates } from '../utils/appUpdates';
import { offlineNavigationUrl } from '../../public/offline-model';

const labels = {
    pt:['Nova versão disponível. Guarda o que estás a editar antes de atualizar.','Atualizar'],
    en:['A new version is available. Save your changes before updating.','Update'],
    es:['Hay una nueva versión. Guarda tus cambios antes de actualizar.','Actualizar'],
    fr:['Une nouvelle version est disponible. Enregistrez vos modifications avant de mettre à jour.','Mettre à jour'],
};

export default function ServiceWorkerRegistration() {
    const { language, isMounted } = useTranslation();
    const path=usePathname();
    const [available, setAvailable] = useState(false);
    const updater = useRef(null);
    useEffect(() => {
        if(!isMounted)return;
        document.documentElement.lang = language;
        // The layout can hydrate before the streamed calendar page. In that
        // case only the page knows when its own language and filters are ready.
        if(/^\/(?:minhas-provas|nacionais|internacionais|tacas|regionais|lazer)?\/?$/.test(path))return;
        delete document.documentElement.dataset.ccBoot;
        window.dispatchEvent(new Event('cycling-app-ready'));
    }, [language,isMounted,path]);
    useEffect(() => {
        try {
            for (const key of Object.keys(localStorage)) {
                if (/^cycling_calendar_list_|^cycling_calendar_minimal_v[1-4]_|^cycling_favorite_changes_v1_|^cycling_events|^cycling_road/.test(key)) localStorage.removeItem(key);
            }
        } catch { /* Storage can be unavailable in private browsing. */ }
        if (process.env.NODE_ENV !== 'production') return;
        updater.current = startAppUpdates({ version:process.env.NEXT_PUBLIC_APP_VERSION, window, document, navigator,
            onUpdate:setAvailable, onCalendarChange:version => {catalogue.expect(version);window.dispatchEvent(new CustomEvent('calendar-data-updated', { detail:version }));} });
        const offlineLink = event => {
            if (navigator.onLine || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            const anchor = event.target.closest?.('a[href]');
            const target = anchor && !anchor.target && offlineNavigationUrl(anchor.href, window.location.href);
            if (target) { event.preventDefault(); event.stopPropagation(); window.location.assign(target); }
        };
        document.addEventListener('click', offlineLink, true);
        return () => { updater.current?.stop(); document.removeEventListener('click', offlineLink, true); };
    }, []);
    const text = labels[language] || labels.pt;
    return available ? <aside role="status" className="fixed bottom-4 left-4 right-4 z-50 mx-auto max-w-lg rounded-xl border border-line bg-surface p-4 text-ink shadow-xl">
        <p className="text-sm">{text[0]}</p><button type="button" onClick={() => updater.current?.applyUpdate()} className="mt-3 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white">{text[1]}</button>
    </aside> : null;
}
