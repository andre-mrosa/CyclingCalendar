'use client';

import { createContext, useContext, useSyncExternalStore } from 'react';
import { lisbonWallClock } from '../utils/planning';

const getToday = () => lisbonWallClock().slice(0, 10);
const LisbonDay = createContext(null);
export function LisbonDayProvider({day,children}){
    return <LisbonDay.Provider value={day}>{children}</LisbonDay.Provider>;
}
const subscribe = callback => {
    const timer = window.setInterval(callback, 30000);
    window.addEventListener('focus', callback);
    document.addEventListener('visibilitychange', callback);
    return () => {
        window.clearInterval(timer);
        window.removeEventListener('focus', callback);
        document.removeEventListener('visibilitychange', callback);
    };
};

// A stable date snapshot updates the list only when the Lisbon calendar day changes.
export function useToday(){
    const original=useContext(LisbonDay);
    // Hydrate with the server day even after midnight or a year change, then
    // update to the current Lisbon date on the first client snapshot.
    return useSyncExternalStore(subscribe,getToday,()=>original||getToday());
}
