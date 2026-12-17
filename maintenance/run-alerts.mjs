import { readFile } from 'node:fs/promises';
import { createECDH } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createClerkClient } from '@clerk/backend';
import { Resend } from 'resend';
import { Prisma } from '@prisma/client';
import { processFavoriteEditions } from '../app/lib/sendEditionAlerts.js';
import { processSearchAlert } from '../app/lib/searchAlerts.js';
import { deliverFavoriteChanges } from '../app/lib/favoriteChangeAlerts.js';
import { processFavoritePush, pushWindow } from '../app/lib/favoritePush.js';
import { sendPush } from '../app/lib/sendPush.js';
import { CALENDAR_SOURCES } from '../app/lib/calendarSources.js';
import { catalogueList } from '../app/lib/publicCatalogue.js';

const emailJobs = [
    ['favorite-editions','favoriteEditionPreference','userId',{follow:true},processFavoriteEditions],
    ['search-alerts','searchAlert','id',{enabled:true},processSearchAlert],
    ['favorite-changes','favoriteChangePreference','userId',{enabled:true},deliverFavoriteChanges],
];
export function validateAlertJob(mode, env, config) {
    if (!['check','email','push'].includes(mode)) throw Error('Modo inválido');
    if (!/^postgres(ql)?:\/\//.test(env.ALERTS_DATABASE_URL || '') ||
        !env.CLERK_SECRET_KEY?.startsWith('sk_live_')) throw Error('Verificar configuração da base e do Clerk');
    if (mode !== 'push' && (!env.RESEND_API_KEY?.startsWith('re_') ||
        !/^[^\r\n]*@[^\s<>]+>?$/.test(env.EDITION_ALERTS_FROM_EMAIL || '') ||
        /onboarding@resend\.dev/i.test(env.EDITION_ALERTS_FROM_EMAIL))) throw Error('Verificar remetente e Resend');
    if (mode !== 'email') {
        try {
            const pair = createECDH('prime256v1');
            pair.setPrivateKey(Buffer.from(env.VAPID_PRIVATE_KEY,'base64url'));
            if (!pair.getPublicKey().equals(Buffer.from(env.VAPID_PUBLIC_KEY,'base64url'))) throw Error();
        } catch { throw Error('Verificar par de chaves VAPID'); }
    }
    if (mode === 'check') return;
    const paths = mode === 'push' ? ['favorite-push'] : emailJobs.map(([name])=>name);
    if (env['EXTERNAL_' + mode.toUpperCase() + '_ENABLED'] !== 'true' ||
        !Array.isArray(config.crons) || config.crons.some(({path}) => paths.some(name=>path.split('?')[0] === '/api/cron/'+name)))
        throw Error('Envio externo desativado ou tarefa ainda presente no Vercel');
}

export async function processBatches({db, jobs, users, events, send}) {
    let failed = false;
    for (const [name,model,field,filter,processRow] of jobs) {
        const counts = {};
        let after;
        do {
            const where = after ? {...filter,[field]:{gt:after}} : filter;
            const rows = await db[model].findMany({where,orderBy:{[field]:'asc'},take:50});
            for (const row of rows) {
                let result = 'failed';
                try {
                    result = await processRow({db,users,events,row,emailAvailable:true,jsonNull:Prisma.DbNull,
                        send:(message,key)=>send(name,message,key)});
                } catch { /* Public logs contain only aggregate delivery states. */ }
                counts[result] = (counts[result] || 0) + 1;
            }
            after = rows.length === 50 ? rows.at(-1)[field] : null;
        } while (after);
        console.log(name, counts);
        if (counts.failed || counts['needs-review']) failed = true;
    }
    return !failed;
}

async function run(mode,env) {
    const config = JSON.parse(await readFile(new URL('../vercel.json',import.meta.url),'utf8'));
    validateAlertJob(mode,env,config);
    process.env.POSTGRES_PRISMA_URL = env.ALERTS_DATABASE_URL;
    const {prisma:db,pool} = await import('../app/lib/db.js');
    try {
        if (mode === 'check') {
            for (const model of [...emailJobs.map(job=>job[1]),'favoritePushSubscription','event','systemLog'])
                await db[model].count();
            console.log('Configuração local e acesso de leitura verificados. Sem chamadas aos fornecedores.');
            return;
        }
        let jobs = emailJobs;
        if (mode === 'push') {
            const zones = await db.favoritePushSubscription.findMany({where:{enabled:true},distinct:['timeZone'],select:{timeZone:true}});
            const {where} = pushWindow(zones,new Date());
            if (!await db.favoritePushSubscription.count({where})) return;
            jobs = [['favorite-push','favoritePushSubscription','id',where,processFavoritePush]];
        }
        const {users} = createClerkClient({secretKey:env.CLERK_SECRET_KEY});
        const events = await catalogueList(db,[],CALENDAR_SOURCES);
        if (!events.length) throw Error('Catálogo vazio');
        const resend = mode === 'email' && new Resend(env.RESEND_API_KEY);
        const send = mode === 'push' ? (_,subscription,message)=>sendPush(subscription,message) :
            (name,message,key)=>resend.emails.send({from:env.EDITION_ALERTS_FROM_EMAIL,...message},{idempotencyKey:name+'/'+key});
        if (!await processBatches({db,jobs,users,events,send})) process.exitCode = 1;
    } finally {
        try { await db.$disconnect(); } finally { await pool.end(); }
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    try { await run(process.argv[2],process.env); }
    catch {
        console.error('Falha nos alertas. Verificar configuração, agendamentos, base e fornecedores.');
        process.exitCode = 1;
    }
}
