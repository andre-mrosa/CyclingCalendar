import { STOPANDGO_ACCESS_ID } from './stopandgoAccess.js';
import { stopAndGoHistory } from './stopandgoPlan.js';

// The database is authoritative. GitHub only keeps a public wake-up time.
export async function stopAndGoGate(db, now = Date.now()) {
    const row = await db?.systemLog?.findUnique?.({where:{id:STOPANDGO_ACCESS_ID}, select:{details:true}});
    if (!row?.details) return null;
    const value = JSON.parse(row.details);
    if (value.status === 200 && value.retryAt === null) return null;
    const until = Date.parse(value.retryAt);
    if (!Number.isFinite(until) || ![401,403,429].includes(value.status)) throw Error('Stop and Go: prazo de retoma inválido');
    return { until, blocked:until > now, status:value.status, retryAt:value.retryAt };
}

export async function stopAndGoSchedule(db, recoveryOnly, now = Date.now()) {
    const gate = await stopAndGoGate(db, now);
    if (gate?.blocked) return {skip:true, wake:gate.until, reason:'HTTP ' + gate.status + ' até ' + gate.retryAt};
    if (!gate && recoveryOnly) return {skip:true, wake:0, reason:'Bloqueio já resolvido'};
    const year = new Date(now).getUTCFullYear();
    const history = await stopAndGoHistory(db, [String(year),String(year+1)], now);
    const plan = history.resume('resume', Boolean(gate));
    if (plan && !plan.urls.length) {
        const midnight = new Date(now).setUTCHours(24,0,0,0);
        return {skip:true, wake:gate ? midnight : 0, reason:plan.deferred.length || gate ? 'Limite diário atingido' : 'Fila vazia'};
    }
    return {skip:false, wake:gate?.until || 0};
}
