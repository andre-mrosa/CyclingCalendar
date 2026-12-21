import { headers } from 'next/headers';
import { cache } from 'react';
import { prisma } from './db.js';
import { login } from './login.js';
import { accountDirectory } from './accountDirectory.js';

const users=accountDirectory(prisma, login);
export const directory=async()=>({users});
export const auth=cache(async()=>{
    const source=await headers();
    if(!source.get('cookie')?.includes('cycling.session_token='))return {userId:null};
    const data=await login().api.getSession({headers:source,query:{disableRefresh:true}});
    if(!data?.user.emailVerified || data.user.id!==data.session.userId)return {userId:null};
    return {userId:data.user.id,sessionId:data.session.id,createdAt:data.session.createdAt};
});
export async function currentUser(){
    const {userId}=await auth();
    return userId?users.getUser(userId):null;
}
