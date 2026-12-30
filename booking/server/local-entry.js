import {receiveAttendance, syncIppanel} from './_next/static/route-BVXpwzIq.js';
import original from './index.js';
export default {
  fetch(request, env, ctx) {
    if(request.headers.get('x-asman-loopback-key')!==env.ASMAN_LOOPBACK_KEY)
      return new Response('Local launcher authorization required', {status:403});
    if(new URL(request.url).pathname==='/internal/ippanel-inbox' && request.method==='POST')return syncIppanel();
    if(new URL(request.url).pathname==='/api/sms/attendance')return receiveAttendance(request);
    const headers=new Headers(request.headers);
    headers.delete('x-asman-loopback-key');
    return original.fetch(new Request(request,{headers}),env,ctx);
  }
};
