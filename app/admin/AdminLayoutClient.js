'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { ArrowLeft, Lock, AlertTriangle, RefreshCw } from 'lucide-react';
import { useUser } from '@/app/components/SessionProvider';

export default function AdminLayout({ children }) {
    const { isLoaded, isSignedIn, user } = useUser();
    const [adminData, setAdminData] = useState(null);
    const [isLoading, setIsLoading] = useState(true);

    const verificationId = useRef(0);

    const verifyAdmin = useCallback(async () => {
        const requestId = ++verificationId.current;
        const checkedUserId = user?.id;
        setAdminData(null);
        setIsLoading(true);
        try {
            const res = await fetch('/api/admin/me', {
                headers: {
                    'Accept': 'application/json',
                }
            });
            const data = await res.json();
            if (res.ok && data.success && requestId === verificationId.current) {
                setAdminData({ ...data, checkedUserId });
            }
        } catch (e) {
            console.error('Error verifying admin access:', e);
        } finally {
            if (requestId === verificationId.current) setIsLoading(false);
        }
    }, [user?.id]);

    useEffect(() => {
        if (!isLoaded) return;
        
        let cancelled = false;
        const verification = verificationId;
        Promise.resolve().then(() => {
            if (cancelled) return;
            if (isSignedIn) verifyAdmin();
            else { setAdminData(null); setIsLoading(false); }
        });
        return () => { cancelled = true; verification.current++; };
    }, [isLoaded, isSignedIn, verifyAdmin]);

    const isAuthorized = adminData?.checkedUserId === user?.id && adminData?.isAdmin;

    if (!isLoaded || isLoading) {
        return (
            <div className="min-h-[80vh] flex flex-col items-center justify-center gap-3 text-slate-400">
                <div className="w-8 h-8 border-4 border-slate-700 border-t-blue-500 rounded-full animate-spin"></div>
                <p className="text-sm font-medium">A verificar credenciais de acesso...</p>
            </div>
        );
    }

    if (!isSignedIn || !isAuthorized) {
        return (
            <div className="min-h-[80vh] max-w-lg mx-auto px-4 flex flex-col items-center justify-center text-center">
                <div className="w-16 h-16 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-500 flex items-center justify-center mb-4 shadow-lg shadow-rose-500/5">
                    <Lock size={32} />
                </div>
                <h1 className="text-2xl font-bold text-slate-900 dark:text-white mb-2">
                    Acesso Restrito
                </h1>
                <p className="text-slate-600 dark:text-slate-400 text-sm mb-4 leading-relaxed">
                    Esta área é reservada à equipa de administração do Cycling Calendar.
                </p>

                {isSignedIn ? (
                    <p className="mb-6 p-4 rounded-xl bg-soft border border-line text-sm text-ink">
                        Não foi possível confirmar permissões de administração para esta sessão. Verifica a conta e tenta novamente.
                    </p>
                ) : (
                    <div className="mb-6 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-900 dark:text-amber-300 font-bold">
                        <AlertTriangle size={15} className="inline-block align-middle shrink-0 mr-1" aria-hidden="true" />Sessão não iniciada neste dispositivo. Inicia sessão primeiro.
                    </div>
                )}

                <div className="flex flex-wrap items-center justify-center gap-3">
                    {!isSignedIn && (
                        <Link href="/sign-in?next=%2Fadmin" className="inline-flex items-center px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold !no-underline">
                            Iniciar sessão
                        </Link>
                    )}
                    <button
                        onClick={verifyAdmin}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
                    >
                        <RefreshCw size={14} />
                        <span>Verificar Novamente</span>
                    </button>
                    <Link 
                        href="/" 
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold transition-all !no-underline"
                    >
                        <ArrowLeft size={14} />
                        <span>Voltar ao Início</span>
                    </Link>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-canvas text-ink">
            <div>
                {children}
            </div>
        </div>
    );
}
