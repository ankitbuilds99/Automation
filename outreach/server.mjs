import { createServer } from 'node:http';
import { timingSafeEqual, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { config } from './config.mjs';
import { openStore, metrics, markEligible, approve, suppress, setPaused } from './store.mjs';
import { providers } from './providers.mjs';
import { engine } from './engine.mjs';
import { advanced, insights, recordOutcome, addSocialTask, importSheet } from './advanced.mjs';
import { smtpSettings } from './smtp.mjs';
const c=config();
if(c.token.length<32||c.token.startsWith('replace-with-')) throw new Error('NEYVRO_API_TOKEN must be a random secret of at least 32 characters');
const db=openStore(c.db), p=providers(c), work={...engine(db,c,p),...advanced(db,c,p)};
const digest=s=>createHash('sha256').update(s).digest();
const expected=digest('Bearer '+c.token);
let running=false;
const headers={'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY'};
const respond=(res,status,data)=>{res.writeHead(status,{...headers,'content-type':'application/json'});res.end(JSON.stringify(data));};
const assets={'/':['dashboard.html','text/html; charset=utf-8'],'/dashboard.js':['dashboard.js','text/javascript; charset=utf-8'],'/dashboard.css':['dashboard.css','text/css; charset=utf-8']};
async function body(req) {
  let size=0;const chunks=[];
  for await(const chunk of req){size+=chunk.length;if(size>1_000_000)throw new Error('Request too large');chunks.push(chunk);}
  return JSON.parse(Buffer.concat(chunks).toString()||'{}');
}
const rows=(sql)=>db.prepare(sql).all();
const routes={
  '/contacts':()=>rows('SELECT c.id,c.name,c.role,c.email,c.status,c.eligibility,c.verified_at,co.name company,co.score FROM contacts c JOIN companies co ON co.id=c.company_id ORDER BY c.id DESC LIMIT 250'),
  '/drafts':()=>rows("SELECT m.*,c.email FROM messages m JOIN contacts c ON c.id=m.contact_id WHERE m.status IN ('draft','approved','sending','uncertain') ORDER BY m.id DESC LIMIT 200"),
  '/reply-drafts':()=>rows('SELECT d.*,r.classification,r.snippet,c.email FROM reply_drafts d JOIN replies r ON r.gmail_id=d.gmail_id JOIN contacts c ON c.id=r.contact_id ORDER BY d.created_at DESC LIMIT 100'),
  '/social-tasks':()=>rows("SELECT s.*,c.name,c.email,c.status contact_status FROM social_tasks s JOIN contacts c ON c.id=s.contact_id WHERE c.status!='suppressed' AND c.email NOT IN(SELECT email FROM suppression) ORDER BY s.contact_id DESC LIMIT 100"),
  '/events':()=>rows('SELECT * FROM events ORDER BY id DESC LIMIT 100'),
  '/metrics':()=>metrics(db),'/insights':()=>insights(db),
  '/readiness':()=>({mailProvider:c.mailProvider,live:c.live,pilotOnly:c.pilotOnly,pilotRecipientCount:c.pilotRecipients.length,research:Boolean(c.tavily),verification:Boolean(c.hunter),ai:Boolean(c.openai||c.router),mailConfigured:c.mailProvider==='smtp'?Boolean(c.smtpHost&&c.smtpUser&&c.smtpPass&&c.imapHost&&c.imapUser&&c.imapPass):Boolean(c.googleId&&c.googleSecret&&c.googleRefresh),sheets:Boolean(c.sheetsId),crm:Boolean(c.crmUrl),booking:Boolean(c.bookingUrl)}),
};
const actions={
  eligible:x=>markEligible(db,Number(x.id),x.note),
  approve:x=>approve(db,Number(x.id)),
  reject:x=>{if(!db.prepare("UPDATE messages SET status='cancelled' WHERE id=? AND status IN ('draft','approved')").run(Number(x.id)).changes)throw new Error('Draft not available');},
  suppress:x=>suppress(db,x.email,'manual'),
  pause:x=>{if(typeof x.paused!=='boolean')throw new Error('Invalid pause state');setPaused(db,x.paused);},
  outcome:x=>recordOutcome(db,Number(x.id),x.stage,Number(x.revenueCents||0)),
  social:x=>addSocialTask(db,Number(x.id),x.url,x.note),
  import:x=>importSheet(db,x.values),
  'check-mail':async()=>{if(c.mailProvider==='smtp')smtpSettings(c);const profile=await p.profile();if(String(profile.emailAddress).toLowerCase()!==String(c.sender).toLowerCase())throw new Error('Mailbox does not match sender');return {mailVerified:true};}
};
const server=createServer(async (req,res)=>{
  if(req.method==='GET'&&Object.hasOwn(assets,req.url)){
    const [file,type]=assets[req.url];res.writeHead(200,{...headers,'content-type':type,'content-security-policy':"default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"});return res.end(readFileSync(new URL('./dashboard/'+file,import.meta.url)));
  }
  if(!timingSafeEqual(digest(req.headers.authorization||''),expected)) return respond(res,401,{error:'Unauthorized'});
  if(req.method==='GET'&&Object.hasOwn(routes,req.url))return respond(res,200,routes[req.url]());
  const match=req.url?.match(/^\/(run|action)\/([a-zA-Z-]+)$/);
  if(req.method!=='POST'||!match) return respond(res,404,{error:'Not found'});
  const handlers=match[1]==='run'?work:actions;
  if(!Object.hasOwn(handlers,match[2]))return respond(res,404,{error:'Not found'});
  if(running&&!(match[1]==='action'&&['pause','suppress'].includes(match[2])))return respond(res,409,{error:'Another job is running; wait for next scheduled run'});
  const ownsLock=!running;
  if(ownsLock)running=true;
  try {
    const result=match[1]==='action'?await handlers[match[2]](await body(req)):await handlers[match[2]]();
    respond(res,200,{stage:match[2],ok:true,...(typeof result==='object'?result:{result})});
  }catch(e){console.error('Job failed:',match[2],String(e.message).slice(0,200));respond(res,match[1]==='action'?400:502,{error:match[1]==='action'?String(e.message).slice(0,200):'Job failed; see service log'});}
  finally{if(ownsLock)running=false;}
});
server.listen(c.port,c.host,()=>console.log('Neyvro worker listening on '+c.host+':'+c.port));
