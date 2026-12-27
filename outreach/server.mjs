import { createServer } from 'node:http';
import { timingSafeEqual, createHash } from 'node:crypto';
import { config } from './config.mjs';
import { openStore, metrics } from './store.mjs';
import { providers } from './providers.mjs';
import { engine } from './engine.mjs';
const c=config();
if(c.token.length<32) throw new Error('NEYVRO_API_TOKEN must be at least 32 characters');
const db=openStore(c.db), work=engine(db,c,providers(c));
const digest=s=>createHash('sha256').update(s).digest();
const expected=digest('Bearer '+c.token);
let running=false;
const respond=(res,status,data)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data));};
createServer(async (req,res)=>{
  if(!timingSafeEqual(digest(req.headers.authorization||''),expected)) return respond(res,401,{error:'Unauthorized'});
  if(req.method==='GET'&&req.url==='/metrics') return respond(res,200,metrics(db));
  const match=req.url?.match(/^\/run\/(research|discover|drafts|send|followups|replies)$/);
  if(req.method!=='POST'||!match) return respond(res,404,{error:'Not found'});
  if(running) return respond(res,409,{error:'Another job is running; wait for next scheduled run'});
  running=true;
  try { respond(res,200,{stage:match[1],...await work[match[1]]()}); }
  catch(e){console.error('Job failed:',match[1],String(e.message).slice(0,200));respond(res,502,{error:'Job failed; see service log'});}
  finally {running=false;}
}).listen(c.port,c.host,()=>console.log('Neyvro worker listening on '+c.host+':'+c.port));
