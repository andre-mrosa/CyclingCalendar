// Only verified, immutable Google subjects establish ownership. Never match
// a local account to another account just because an email string is equal.
export async function inspectAccounts(client) {
    const rows = [], emails = new Set(), subjects = new Set(), ids = new Set();
    const counts = {total:0, google:0, password:0, emailOnly:0, unverified:0,
        mfa:0, blocked:0, conflict:0, unsupported:0, favorites:0, subscriptions:0, admins:0};
    for (let offset=0; ; ) {
        const {data,totalCount} = await client.users.getUserList({limit:100,offset,orderBy:'+created_at'});
        if (offset && counts.total !== totalCount) throw Error('Inventory changed');
        counts.total=totalCount;
        for(const user of data) {
            const primary = user.emailAddresses.find(e=>e.id===user.primaryEmailAddressId);
            const email = primary?.emailAddress?.trim().toLowerCase();
            const google = user.externalAccounts.filter(a=>a.provider==='oauth_google'||a.provider==='google');
            const subject = google[0]?.providerUserId;
            if (user.passwordEnabled) counts.password++;
            if (!email || primary?.verification?.status!=='verified') counts.unverified++;
            if (user.twoFactorEnabled) counts.mfa++;
            if (user.banned || user.locked) counts.blocked++;
            if (!google.length) counts.emailOnly++;
            if (subject) counts.google++;
            if (user.externalAccounts.length !== google.length || google.length>1 ||
                (google.length && (!subject || google[0].emailAddress?.toLowerCase()!==email ||
                    google[0].verification?.status!=='verified'))) counts.unsupported++;
            if (!/^user_[A-Za-z0-9]+$/.test(user.id) || ids.has(user.id) || emails.has(email) ||
                (subject && subjects.has(subject))) counts.conflict++;
            ids.add(user.id);
            emails.add(email);
            if(subject)subjects.add(subject);
            const favorites=user.unsafeMetadata?.favorites || [];
            if (favorites.length) counts.favorites++;
            if (user.publicMetadata?.role==='admin') counts.admins++;
            if (user.privateMetadata?.calendarSubscriptionToken) counts.subscriptions++;
            rows.push({user,email,subject});
        }
        offset+=data.length;
        if(offset===totalCount)break;
        if(!data.length || offset>totalCount || offset>10000)throw Error('Incomplete inventory');
    }
    return {counts,rows};
}

// An all-or-nothing first import. Never replace local accounts, re-enable
// deleted accounts or copy password hashes, sessions or provider tokens.
export async function importAccounts(db, inventory) {
    const {counts, rows}=inventory;
    if (!rows.length || counts.total !== rows.length ||
        ['mfa','blocked','unverified','conflict','unsupported'].some(k=>counts[k])) throw Error('Review required');
    return db.$transaction(async tx=>{
        if(await tx.ccUser.count()) throw Error('Already initialized');
        for(const {user,email,subject} of rows) {
            const {favorites=[],favoriteEditionExclusions=[]}=user.unsafeMetadata || {};
            if (![favorites,favoriteEditionExclusions].every(a=>Array.isArray(a)&&a.every(s=>typeof s==='string'))) throw Error('Review favorites');
            const privateData = {};
            if(user.privateMetadata?.calendarSubscriptionToken) privateData.calendarSubscriptionToken=user.privateMetadata.calendarSubscriptionToken;
            const publicData = {};
            for(const k of ['role','deletionRequested','deletionType','deletionRequestedAt','dataClearedAt']) {
                if(user.publicMetadata?.[k]!=null) publicData[k]=user.publicMetadata[k];
            }
            await tx.ccUser.create({data:{
                id:user.id,email,emailVerified:true,createdAt:new Date(user.createdAt),
                name:[user.firstName,user.lastName].filter(Boolean).join(' ') || user.username || email.split('@')[0],
                profile:{create:{privateData,publicData,favorites:{favorites,favoriteEditionExclusions},
                    lastSignInAt:user.lastSignInAt ? new Date(user.lastSignInAt) : null}},
                ...(subject?{accounts:{create:{id:crypto.randomUUID(),providerId:'google',accountId:subject}}}:{})
            }});
        }
        return rows.length;
    },{isolationLevel:'Serializable'});
}
