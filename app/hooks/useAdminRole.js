'use client';
import { useUser } from '@/app/components/SessionProvider';

export function useAdminRole() {
    const {user}=useUser();
    const isMaster=user?.role==='master_admin';
    return {isAdmin:isMaster||user?.role==='admin',isMaster};
}
