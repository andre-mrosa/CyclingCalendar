import {login} from '../../../lib/login.js';
import {handleLogin} from '../../../lib/loginRequests.js';

export const dynamic='force-dynamic';
export function GET(request){return handleLogin(request,login,process.env);}
export const POST=GET;
