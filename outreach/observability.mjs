import {now} from './store.mjs';
export function instrument(db,p){
 const names={search:'research',ai:'llm',discover:'discovery',verify:'verification',profile:'mail',thread:'mail',inboundFrom:'mail',bounces:'mail',send:'mail',notify:'slack',sheetRead:'sheets',sheetWrite:'sheets',crm:'crm'};
 return Object.fromEntries(Object.entries(p).map(([name,fn])=>[name,typeof fn!=='function'?fn:async(...args)=>{
  const start=performance.now();let success=0;
  try{const res=await fn(...args);success=1;return res;}
  finally{
    // No request or response contents are logged; token counts are unknown unless provider reports them.
    try{db.prepare('INSERT INTO provider_usage(provider,operation,success,duration_ms,created_at) VALUES(?,?,?,?,?)').run(names[name]||'other',name,success,Math.round(performance.now()-start),now());}catch{}
  }
 }]));
}
export function operations(db){
 const usage=db.prepare("SELECT provider,operation,count(*) calls,sum(success) successful,round(avg(duration_ms)) average_ms FROM provider_usage WHERE created_at>=datetime('now','-7 days') GROUP BY provider,operation ORDER BY calls DESC").all();
 const timeline=db.prepare("SELECT substr(sent_at,1,10) day,count(*) sends FROM messages WHERE status='sent' AND sent_at>=datetime('now','-30 days') GROUP BY day ORDER BY day").all();
 const replyLag=db.prepare("SELECT round(avg((julianday(r.created_at)-julianday(m.sent_at))*24),1) average_hours FROM messages m JOIN (SELECT contact_id,min(created_at) created_at FROM replies GROUP BY contact_id) r ON r.contact_id=m.contact_id WHERE m.step=0 AND m.status='sent' AND r.created_at>=m.sent_at").get();
 return {usage,timeline,replyLag};
}
