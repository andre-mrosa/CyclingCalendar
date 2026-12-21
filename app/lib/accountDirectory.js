// Privileged reads stay on the server. Client profile responses use a separate
// projection which never includes subscription credentials or provider tokens.
export function accountView(row) {
    if(!row)return null;
    const {id,email,emailVerified,name,image,createdAt,profile}=row;
    const primaryEmailAddress={id,emailAddress:email,verification:{status:emailVerified?'verified':'unverified'}};
    const [firstName,...rest]=(name||'').split(' ');
    return {id,email,fullName:name,firstName,lastName:rest.join(' '),imageUrl:image,createdAt,
        lastSignInAt:row.sessions?.[0]?.createdAt || profile?.lastSignInAt,
        primaryEmailAddressId:id,primaryEmailAddress,emailAddresses:[primaryEmailAddress],
        publicMetadata:profile?.publicData||{},privateMetadata:profile?.privateData||{},
        unsafeMetadata:profile?.favorites||{}};
}
export function publicProfile(row) {
    const {id,fullName,primaryEmailAddress,emailAddresses,primaryEmailAddressId,unsafeMetadata}=accountView(row);
    const calendarConnected=row.accounts?.some(account=>account.calendarGranted===true)??false;
    return {id,fullName,primaryEmailAddress,emailAddresses,primaryEmailAddressId,unsafeMetadata,calendarConnected};
}
export function accountDirectory(db, getLogin) {
    const include={profile:true};
    const getUser=async id=>accountView(await db.ccUser.findUnique({where:{id},include}));
    return {
        getUser,
        getCount:()=>db.ccUser.count(),
        async getUserList({limit=100,offset=0}={}) {
            const rows=await db.ccUser.findMany({include:{profile:true,sessions:{
                select:{createdAt:true},take:1,orderBy:{createdAt:'desc'}}},orderBy:{createdAt:'desc'},take:limit,skip:offset});
            return {data:rows.map(accountView),totalCount:await db.ccUser.count()};
        },
        async updateUserMetadata(userId,{publicMetadata,privateMetadata,unsafeMetadata}) {
            const data={};
            if(publicMetadata) data.publicData=publicMetadata;
            if(privateMetadata) data.privateData=privateMetadata;
            if(unsafeMetadata) data.favorites=unsafeMetadata;
            return db.ccProfile.upsert({where:{userId},create:{userId,...data},update:data});
        },
        deleteUser:id=>db.ccUser.delete({where:{id}}),
        async getUserOauthAccessToken(userId) {
            const account=await db.ccAccount.findUnique({where:{userId_providerId:{userId,providerId:'google'}},
                select:{id:true,calendarGranted:true}});
            if(!account?.calendarGranted)return {data:[]};
            const {accessToken}=await getLogin().api.getAccessToken({body:{accountId:account.id,userId}});
            return {data:accessToken?[{token:accessToken}]:[]};
        },
    };
}
