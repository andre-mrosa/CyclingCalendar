'use client';
import useSWR from 'swr';
import {Panel,dateTime,Notice,Status,Empty} from './ui';
import styles from '../admin.module.css';
const fetcher=async url=>{const response=await fetch(url);if(!response.ok)throw Error('Estado das organizações indisponível');return response.json();};
export default function OrganizerSources(){
 const {data,error}=useSWR('/api/admin/organizers',fetcher,{refreshInterval:300000});
 return <Panel title="Organizações" description="Recolha mensal · dia 1 às 05:10 UTC no GitHub Actions.">
  {error&&<Notice error>{error.message}</Notice>}
  {!data&&!error&&<Empty busy/>}
  {data?.sources?.map(source=><article key={source.id} className={styles.organizerSource}>
   <div className={styles.organizerHeading}><h4>{source.name}</h4><Status value={source.status==='running'?'running':source.status==='error'?'error':source.status==='not-run'?'pending':'done'}/></div>
   <p>{source.message||'Ainda sem recolha'}</p>
   <dl><div><dt>Próxima consulta</dt><dd>{dateTime(source.nextCheckAt)}</dd></div><div><dt>Última consulta</dt><dd>{dateTime(source.lastAttemptAt)}</dd></div></dl>
   {source.error&&<Notice error>{source.error}</Notice>}{source.warnings?.map(warning=><p key={warning} className={styles.warning}>{warning}</p>)}
   {source.events?.length>0&&<details><summary>{source.events.length} provas verificadas</summary><ul>{source.events.map(event=><li key={event.id}><span>{event.title}</span><small>{event.date}</small></li>)}</ul></details>}
  </article>)}
 </Panel>;
}
