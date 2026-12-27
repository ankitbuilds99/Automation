import { experimentVariant } from './advanced.mjs';
import { readFileSync } from 'node:fs';
import { now, normalizeEmail, validEmail, putContact, event, suppress, halted } from './store.mjs';
const prompt = name => readFileSync(new URL('./prompts/'+name+'.txt',import.meta.url),'utf8');
const DAY=86400000;
const future = days => new Date(Date.now()+days*DAY).toISOString();
const cutoff = days => new Date(Date.now()-days*DAY).toISOString();
const header = (message,name) => message.payload?.headers?.find(x=>x.name.toLowerCase()===name.toLowerCase())?.value || '';
const incoming = m => !(m.labelIds||[]).includes('SENT');
const classifications = new Set(['interested','question','objection','not_interested','opt_out','out_of_office','bounce','other']);
function bounded(v,max) {if(typeof v!=='string'||!v.trim()||v.length>max) throw new Error('Invalid AI text'); return v.trim();}
function score(v) {if(!Number.isInteger(v)||v<0||v>100) throw new Error('Invalid score');return v;}
export function validateResearch(raw,sources) {
  const urls=new Set(sources.map(s=>s.url));
  const fit=score(raw.fit), signal=score(raw.signal);
  if(!Array.isArray(raw.signals)||raw.signals.length>5) throw new Error('Invalid signals');
  const signals=raw.signals.map(s=>{if(!urls.has(s.url)) throw new Error('Unverified source URL'); return {description:bounded(s.description,500),url:s.url};});
  return {summary:bounded(raw.summary,1500),fit,signal:signals.length?signal:0,signals,sources:sources.map(({url,title})=>({url,title})),score:Math.round(fit*.65+(signals.length?signal:0)*.35)};
}
export function validateDraft(raw,subject) {
  const s=bounded(raw.subject,150), body=bounded(raw.body,1500);
  if(/[\r\n]/.test(s)||/https?:\/\/|<\/?[a-z][^>]*>/i.test(body)||body.split(/\s+/).length>100) throw new Error('Draft failed content validation');
  if(subject && s!==subject) throw new Error('Follow-up subject mismatch');
  return {subject:s,body};
}
function footer(c) {
  if(!c.senderName||!c.address||!validEmail(c.sender||'')) throw new Error('Configure sender email, name and business postal address');
  return '\n\n'+c.senderName+'\nNeyvro AI\n'+c.address+'\nIf you prefer not to receive future emails, reply "unsubscribe".';
}
function texts(part) {
  if(!part) return '';
  let s='';
  if(part.body?.data) s=Buffer.from(part.body.data,'base64url').toString('utf8').slice(0,50000);
  return s+'\n'+(part.parts||[]).map(texts).join('\n');
}
function dsnRecipients(m) {
  const data=texts(m.payload)+'\n'+(m.snippet||'');
  const out=new Set();
  for(const match of data.matchAll(/(?:Final-Recipient|Original-Recipient):\s*(?:rfc822;\s*)?([^\s<>;,]+)/gi)) {
    const email=normalizeEmail(match[1]); if(validEmail(email)) out.add(email);
  }
  return [...out];
}
export function engine(db,c,p) {
  async function each(rows,kind,fn) {
    let processed=0,failed=0;
    for(const row of rows) {
      try {await fn(row);processed++;}
      catch(e) {failed++;event(db,kind+'_failed',row.id,e instanceof Error?e.message:'Unknown failure');}
    }
    return {processed,failed};
  }
  async function research() {
    const rows=db.prepare('SELECT * FROM companies WHERE research IS NULL ORDER BY id LIMIT ?').all(c.batch);
    return each(rows,'research',async r=>{
      const sources=await p.search(r);
      if(!sources.length) throw new Error('No research sources');
      const result=validateResearch(await p.ai(prompt('research'),{company:r.name,domain:r.domain,product:c.product,sources}),sources);
      db.prepare('UPDATE companies SET research=?,score=?,updated_at=? WHERE id=?').run(JSON.stringify(result),result.score,now(),r.id);
    });
  }
  async function discover() {
    const rows=db.prepare("SELECT * FROM companies WHERE score>=? AND NOT EXISTS (SELECT 1 FROM events WHERE kind='discovery_complete' AND entity_id=companies.id) ORDER BY score DESC,id LIMIT ?").all(c.minScore,c.batch);
    return each(rows,'discover',async r=>{
      const candidates=await p.discover(r.domain);
      for(const candidate of candidates) {
        if(!validEmail(normalizeEmail(candidate.email))) continue;
        const contact=putContact(db,r.id,candidate.name,candidate.role,candidate.email);
        if(contact.company_id!==r.id||contact.status!=='new') continue;
        if(await p.verify(contact.email)) db.prepare('UPDATE contacts SET verified_at=? WHERE id=?').run(now(),contact.id);
        else suppress(db,contact.email,'verification_failed');
      }
      event(db,'discovery_complete',r.id,String(candidates.length));
    });
  }
  async function makeDraft(contact,step,previous) {
    const research=JSON.parse(contact.research);
    const variant=step===0&&c.experiment?experimentVariant(db,contact):null;
    const raw=await p.ai(prompt('email')+(variant==='A'?'\nVariant A: subject emphasizes the business challenge.':variant==='B'?'\nVariant B: subject emphasizes a potential business outcome without promising results.':''),{product:c.product,company:contact.company_name,person:{name:contact.name,role:contact.role},research,step,previous:previous?{subject:previous.subject,body:previous.body}:null});
    const draft=validateDraft(raw,previous?.subject);
    db.prepare('INSERT OR IGNORE INTO messages(contact_id,step,subject,body) VALUES(?,?,?,?)').run(contact.id,step,draft.subject,draft.body+footer(c));
  }
  const join="SELECT contacts.*,companies.name company_name,companies.research FROM contacts JOIN companies ON companies.id=contacts.company_id ";
  async function drafts() {
    const rows=db.prepare(join+"WHERE contacts.status='new' AND contacts.eligibility IS NOT NULL AND contacts.verified_at>=? AND companies.score>=? AND contacts.email NOT IN (SELECT email FROM suppression) AND NOT EXISTS(SELECT 1 FROM messages WHERE contact_id=contacts.id) ORDER BY companies.score DESC,contacts.id LIMIT ?").all(cutoff(30),c.minScore,c.batch);
    return each(rows,'draft',r=>makeDraft(r,0));
  }
  async function recordReply(contact,m) {
    if(db.prepare('SELECT 1 FROM replies WHERE gmail_id=?').get(m.id)) return;
    const snippet=String(m.snippet||'').slice(0,2000);
    // Pause before calling AI so classification failure cannot allow a later send.
    db.prepare("UPDATE contacts SET status='replied',next_at=NULL WHERE id=? AND status!='suppressed'").run(contact.id);
    db.prepare("UPDATE messages SET status='cancelled' WHERE contact_id=? AND status IN ('draft','approved')").run(contact.id);
    let classification='other';
    if(/mailer-daemon|postmaster/i.test(header(m,'From'))) classification='bounce';
    else if(/\bunsubscribe\b|\bremove me\b|\bdo not (contact|email)\b|\bstop (emailing|contacting)\b/i.test(snippet)) classification='opt_out';
    else {
      try {const result=await p.ai(prompt('reply'),{snippet}); if(classifications.has(result.classification)) classification=result.classification;}
      catch(e){event(db,'reply_classification_failed',contact.id,'Manual review required');}
    }
    if(['opt_out','bounce'].includes(classification)) suppress(db,contact.email,classification);
    db.prepare('INSERT OR IGNORE INTO replies VALUES(?,?,?,?,?)').run(m.id,contact.id,classification,snippet,now());
    if(['interested','question','objection'].includes(classification)) {try {await p.notify('Neyvro: '+classification+' reply from '+contact.email+'; review Gmail.');} catch {event(db,'notification_failed',contact.id,'Slack notification failed; review Gmail');}}
  }
  async function inspectThread(contact) {
    if(!contact.thread_id) return null;
    const thread=await p.thread(contact.thread_id);
    if(!Array.isArray(thread.messages)||!thread.messages.length) throw new Error('Cannot inspect Gmail thread');
    for(const m of thread.messages.filter(incoming)) await recordReply(contact,m);
    // Also catch replies sent as new conversations. Search since the first outbound send.
    const initial=db.prepare("SELECT sent_at FROM messages WHERE contact_id=? AND step=0 AND status='sent'").get(contact.id);
    if(initial?.sent_at) for(const m of await p.inboundFrom(contact.email,initial.sent_at)) {
      if(incoming(m)) await recordReply(contact,m);
    }
    return thread;
  }
  async function scanBounces() {
    for(const m of await p.bounces()) {
      if(!/mailer-daemon|postmaster/i.test(header(m,'From'))) continue;
      for(const email of dsnRecipients(m)) {
        const contact=db.prepare('SELECT * FROM contacts WHERE email=?').get(email);
        if(contact?.sent_at && contact.status!=='suppressed') {suppress(db,email,'bounce');event(db,'bounce',contact.id,m.id);}
      }
    }
  }
  async function replies() {
    await scanBounces();
    const rows=db.prepare("SELECT * FROM contacts WHERE thread_id IS NOT NULL AND status IN ('sent','replied') ORDER BY id").all();
    return each(rows,'reply',inspectThread);
  }
  async function followups() {
    const rows=db.prepare(join+"WHERE contacts.status='sent' AND contacts.step<2 AND contacts.next_at<=? AND contacts.email NOT IN(SELECT email FROM suppression) AND NOT EXISTS(SELECT 1 FROM messages WHERE contact_id=contacts.id AND step=contacts.step+1) ORDER BY contacts.next_at LIMIT ?").all(now(),c.batch);
    return each(rows,'followup',async r=>{
      await inspectThread(r);
      if(db.prepare('SELECT status FROM contacts WHERE id=?').get(r.id).status!=='sent') return;
      const previous=db.prepare("SELECT * FROM messages WHERE contact_id=? AND step=0 AND status='sent'").get(r.id);
      if(!previous) throw new Error('Original message missing');
      await makeDraft(r,r.step+1,previous);
    });
  }
  async function send() {
    if(!c.live||halted(db)) return {sent:0,disabled:true};
    footer(c);
    if(c.pilotOnly&&(!c.pilotRecipients?.length||c.pilotRecipients.some(x=>!validEmail(x))))return {sent:0,disabled:true,reason:'Pilot recipient allowlist required'};
    const profile=await p.profile();
    if(normalizeEmail(profile.emailAddress)!==normalizeEmail(c.sender)) throw new Error('Gmail account does not match configured sender');
    // Fail closed if bounce polling is unavailable.
    await scanBounces();
    const rows=db.prepare(`SELECT messages.*, contacts.email, contacts.status contact_status, contacts.eligibility, contacts.verified_at, contacts.thread_id contact_thread, contacts.step contact_step, contacts.next_at
      FROM messages JOIN contacts ON contacts.id=messages.contact_id
      WHERE messages.status='approved' AND contacts.eligibility IS NOT NULL AND contacts.verified_at>=? AND contacts.email NOT IN(SELECT email FROM suppression)
      AND ((messages.step=0 AND contacts.status='new') OR (messages.step=contacts.step+1 AND contacts.status='sent' AND contacts.next_at<=?))
      ORDER BY messages.id LIMIT ?`).all(cutoff(30),now(),c.batch);
    let sent=0,failed=0;
    for(const r of rows) {
      if(halted(db)) break;
      if(c.pilotOnly&&!c.pilotRecipients.includes(r.email))continue;
      let inReplyTo;
      try {
        if(!(await p.verify(r.email))) { suppress(db,r.email,'verification_failed'); continue; }
        db.prepare('UPDATE contacts SET verified_at=? WHERE id=?').run(now(),r.contact_id);
        if(r.step>0) {
          const thread=await inspectThread({id:r.contact_id,email:r.email,thread_id:r.contact_thread});
          const last=thread.messages.filter(m=>(m.labelIds||[]).includes('SENT')).at(-1);
          inReplyTo=last&&header(last,'Message-ID');
          if(!inReplyTo) throw new Error('Original RFC Message-ID unavailable');
        }
        db.exec('BEGIN IMMEDIATE');
        try {
          const count=db.prepare('SELECT count(*) n FROM messages WHERE attempt_at>=?').get(now().slice(0,10)+'T00:00:00.000Z').n;
          const fresh=db.prepare('SELECT * FROM contacts WHERE id=?').get(r.contact_id);
          if(count>=c.daily||halted(db)||!fresh.eligibility||!['new','sent'].includes(fresh.status)||db.prepare('SELECT 1 FROM suppression WHERE email=?').get(r.email)) {db.exec('ROLLBACK');continue;}
          const claimed=db.prepare("UPDATE messages SET status='sending',attempt_at=? WHERE id=? AND status='approved'").run(now(),r.id).changes;
          db.exec('COMMIT');
          if(!claimed) continue;
        }catch(e){db.exec('ROLLBACK');throw e;}
        // A send is never retried automatically: a timeout may mean Gmail accepted it.
        try {
          const result=await p.send({to:r.email,from:c.sender,subject:r.subject,body:r.body,threadId:r.contact_thread,inReplyTo});
          if(!result.id||!result.threadId) throw new Error('Missing Gmail send confirmation');
          db.exec('BEGIN IMMEDIATE');
          try {
            db.prepare("UPDATE messages SET status='sent',sent_at=?,gmail_id=?,thread_id=? WHERE id=?").run(now(),result.id,result.threadId,r.id);
            db.prepare("UPDATE contacts SET status='sent',step=?,sent_at=?,next_at=?,message_id=?,thread_id=? WHERE id=? AND status IN ('new','sent')").run(r.step,now(),r.step<2?future(r.step===0?3:4):null,result.id,result.threadId,r.contact_id);
            db.exec('COMMIT');
          } catch(e) {db.exec('ROLLBACK');throw e;}
          sent++;
        } catch(e) {
          db.prepare("UPDATE messages SET status='uncertain' WHERE id=? AND status='sending'").run(r.id);
          throw e;
        }
      } catch(e) {failed++;event(db,'send_failed',r.id,String(e.message));}
    }
    return {sent,failed};
  }
  return {research,discover,drafts,send,followups,replies};
}
