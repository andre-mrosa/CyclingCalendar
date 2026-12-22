import {raceText} from '../i18n/raceFactsCopy';

export function factPayload(form){
    if(!form.routes?.length&&!form.fees?.length)return {};
    return {facts:{
        routes:(form.routes||[]).map(r=>({km:Number(r.km),...(r.gainM!==''?{gainM:Number(r.gainM)}:{})})),
        fees:(form.fees||[]).map(r=>({from:r.from,until:r.until,cents:Math.round(Number(r.price)*100)})),
    },authorizeFacts:form.authorizeFacts};
}

export default function FactsForm({language,form,set}){
    const tr=key=>raceText(language,key);
    return <fieldset className="space-y-4 rounded-xl border border-line p-4">
        <legend>{tr('heading')}</legend>
        {['routes','fees'].map(kind=>{
            const rows=form[kind]||[],route=kind==='routes';
            return <div key={kind} className="space-y-3">
                {rows.map((row,i)=><div key={i} className="grid gap-2 sm:grid-cols-2">
                    {Object.keys(row).map(key=>{
                        const date=key==='from'||key==='until';
                        return <label key={key} className="text-sm">{tr(key==='km'?'distance':key==='gainM'?'gain':key)}
                            <input type={date?'date':'number'} className="w-full rounded-lg border border-line p-2 block bg-surface"
                                step={date||key==='gainM'?1:0.01} min={date?key==='until'?row.from:undefined:key==='km'?0.01:0}
                                required={key!=='gainM'} max={date?form.start:key==='gainM'?150000:10000}
                                value={row[key]} onChange={e=>set(kind,rows.map((item,j)=>i===j?{...row,[key]:e.target.value}:item))}/>
                        </label>;
                    })}
                    <button className="text-sm underline" type="button" onClick={()=>set(kind,rows.filter((_,j)=>i!==j))}>{tr('remove')}</button>
                </div>)}
                {rows.length<(route?10:12)&&<button type="button" className="text-sm underline" onClick={()=>set(kind,[...rows,route?{km:'',gainM:''}:{price:'',from:'',until:''}])}>+ {tr(route?'add':'addFee')}</button>}
            </div>;
        })}
        {!!(form.routes?.length||form.fees?.length)&&<label className="flex items-start gap-2 text-sm"><input type="checkbox" required checked={!!form.authorizeFacts} onChange={e=>set('authorizeFacts',e.target.checked)}/>{tr('authority')}</label>}
    </fieldset>;
}
