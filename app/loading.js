'use client';
import {useTranslation} from './i18n/useTranslation';

export default function Loading() {
    const {language,t}=useTranslation();
    const labels={
        pt:['Se a ligação estiver lenta, podes consultar a cópia guardada neste dispositivo.','Consultar offline'],
        en:['If your connection is slow, open the copy saved on this device.','View offline'],
        es:['Si la conexión es lenta, consulta la copia guardada en este dispositivo.','Ver sin conexión'],
        fr:['Si la connexion est lente, consulte la copie enregistrée sur cet appareil.','Voir hors ligne'],
    }[language];
    return <section className="mx-auto max-w-xl px-6 py-16" role="status" aria-live="polite">
        <h1 className="text-xl font-semibold">{t('action_loading_events')}</h1>
        <p className="mt-3 text-muted">{labels[0]}</p>
        <a className="mt-5 inline-block text-brand underline" href="/offline.html">{labels[1]}</a>
    </section>;
}
