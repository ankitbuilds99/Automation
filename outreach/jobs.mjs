import {randomUUID} from 'node:crypto';
import {now,event} from './store.mjs';
export const readyJob=(kind,entity)=>`NOT EXISTS (SELECT 1 FROM jobs j WHERE j.kind='${kind}' AND j.entity_id=${entity} AND (j.state='dead' OR j.available_at>strftime('%Y-%m-%dT%H:%M:%fZ','now') OR (j.state='running' AND j.lease_until>strftime('%Y-%m-%dT%H:%M:%fZ','now'))))`;
export function claimJob(db,kind,id,{clock=Date.now,leaseMs=900000}={}){
 const at=new Date(clock()).toISOString(),until=new Date(clock()+leaseMs).toISOString(),lease=randomUUID();
 db.exec('BEGIN IMMEDIATE');
 try{
  db.prepare("INSERT OR IGNORE INTO jobs(kind,entity_id,state,attempts,available_at) VALUES(?,?,'pending',0,?)").run(kind,id,at);
  db.prepare("UPDATE jobs SET state='dead',lease_until=NULL,lease_token=NULL WHERE kind=? AND entity_id=? AND state='running' AND lease_until<=? AND attempts>=5").run(kind,id,at);
  const r=db.prepare("UPDATE jobs SET state='running',attempts=attempts+1,lease_until=?,lease_token=? WHERE kind=? AND entity_id=? AND state!='dead' AND available_at<=? AND (state!='running' OR lease_until<=?)").run(until,lease,kind,id,at,at);
  db.exec('COMMIT');return r.changes?lease:null;
 }catch(e){db.exec('ROLLBACK');throw e;}
}
export function finishJob(db,kind,id,lease){
 return Boolean(db.prepare("DELETE FROM jobs WHERE kind=? AND entity_id=? AND lease_token=? AND state='running'").run(kind,id,lease).changes);
}
export function failJob(db,kind,id,lease,{clock=Date.now,maxAttempts=5}={}){
 const j=db.prepare("SELECT attempts FROM jobs WHERE kind=? AND entity_id=? AND lease_token=? AND state='running'").get(kind,id,lease);
 if(!j)return false;
 const dead=j.attempts>=maxAttempts;
 const delay=Math.min(6*3600000,60000*2**(j.attempts-1));
 db.prepare("UPDATE jobs SET state=?,available_at=?,lease_until=NULL,lease_token=NULL WHERE kind=? AND entity_id=? AND lease_token=?").run(dead?'dead':'retry',new Date(clock()+delay).toISOString(),kind,id,lease);
 return true;
}
export function retryDead(db,kind,id){
 if(!['research','discover','draft','followup','reply'].includes(kind))throw new Error('Unknown retry-safe stage');
 return Boolean(db.prepare("UPDATE jobs SET state='retry',attempts=0,available_at=?,lease_until=NULL,lease_token=NULL WHERE kind=? AND entity_id=? AND state='dead'").run(now(),kind,id).changes);
}
export function queueSummary(db){
 return db.prepare("SELECT kind,state,count(*) count,min(available_at) next_at FROM jobs GROUP BY kind,state ORDER BY kind,state").all();
}
