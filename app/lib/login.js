import {pool} from './db.js';
import {createLogin} from './authConfig.js';

const instances = new Map();
export function login(temporary=false,consent=false) {
    const key=Number(temporary)+2*Number(consent);
    if(!instances.has(key))instances.set(key,createLogin(pool,process.env,{temporary,consent}));
    return instances.get(key);
}
