import { sleep } from 'workflow';
import { deliverFavoritePushBatch } from './favoritePushSteps.js';

// Wake on local hour boundaries for the enabled time zones. Retry failed
// transports sooner. Keep the one-hour overlap for delayed daily starters.
export async function favoritePushWorkflow(startedAt) {
    'use workflow';
    const slot = 15 * 60000;
    let time = new Date(startedAt).getTime();
    const end = time + 25 * 3600000;
    while (time <= end) {
        let next;
        try {
            const result = await deliverFavoritePushBatch();
            if (result?.unavailable) return;
            next = Date.parse(result?.nextAt);
        } catch { /* Retry only outstanding subscriptions in the next slot. */ }
        time = next > time ? next : Math.floor(time / slot) * slot + slot;
        if (time <= end) await sleep(new Date(time));
    }
}
