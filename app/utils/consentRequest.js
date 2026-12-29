// The banner and tracker mount together. Share only the pending GET in the
// current browser document, never a stored decision or a server-side cache.
let pending;
export function readConsent(){
    if(!pending){
        pending=fetch('/api/analytics/consent',{cache:'no-store'})
            .then(response=>{
                if(!response.ok)throw Error('Preference unavailable');
                return response.json();
            }).finally(()=>{pending=undefined;});
    }
    return pending;
}
