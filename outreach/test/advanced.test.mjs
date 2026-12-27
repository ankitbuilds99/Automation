import test from 'node:test';
import assert from 'node:assert/strict';
import { openStore,putCompany,putContact,markEligible,now,suppress } from '../store.mjs';
import { experimentVariant,recordOutcome,insights,importSheet,addSocialTask,advanced } from '../advanced.mjs';
import { smtpProvider,smtpSettings,imapMessage } from '../smtp.mjs';

function fixture(){
 const db=openStore(':memory:');const co=putCompany(db,'Example','example.org');const c=putContact(db,co.id,'Pat','Founder','pat@example.org');
 markEligible(db,c.id,'Verified permission from recipient');
 return {db,co,c};
}
test('stable experiment cohort and verified outcome attribution',()=>{
 const {db,co,c}=fixture(),other=putContact(db,co.id,'Sam','CEO','sam@example.org');
 assert.equal(experimentVariant(db,c),experimentVariant(db,other));
 assert.throws(()=>recordOutcome(db,c.id,'won',10000));
 db.prepare("INSERT INTO messages(contact_id,step,subject,body,status,sent_at) VALUES(?,0,'Subject','Body','sent',?)").run(c.id,now());
 recordOutcome(db,c.id,'won',12500);
 const result=insights(db);assert.equal(result.outcomes.revenue_cents,12500);assert.equal(result.variants[0].sent_contacts,1);
 assert.match(result.learning,/Insufficient/);
});
test('sheet import cannot grant contact eligibility; invalid sheet rolls back',()=>{
 const db=openStore(':memory:');assert.equal(importSheet(db,[['company','website','email','eligibility'],['ACME','acme.example','a@acme.example','yes']]),1);
 assert.equal(db.prepare('SELECT eligibility FROM contacts').get().eligibility,null);
 assert.throws(()=>importSheet(db,[['company','website'],['B','b.example'],['bad','bad']]));
 assert.equal(db.prepare('SELECT count(*) n FROM companies').get().n,1);
});
test('CRM synchronization suppresses identical repeat events',async()=>{
 const {db,c}=fixture();db.prepare('UPDATE contacts SET sent_at=? WHERE id=?').run(now(),c.id);let calls=0;
 const w=advanced(db,{crmUrl:'https://example.org/webhook',batch:5},{crm:async(_data,key)=>{calls++;assert.match(key,/^neyvro-/)}});
 assert.equal((await w.crm()).processed,1);assert.equal((await w.crm()).processed,0);assert.equal(calls,1);
});
test('interested reply drafts add configured booking link and never send',async()=>{
 const {db,c}=fixture();db.prepare("UPDATE contacts SET status='replied' WHERE id=?").run(c.id);
 db.prepare("INSERT INTO replies VALUES('reply1',?,'interested','demo?',?)").run(c.id,now());
 const w=advanced(db,{batch:5,bookingUrl:'https://example.org/book',product:'Neyvro'},{ai:async()=>({body:'Thanks for your interest! Happy to show the product.'})});
 assert.equal((await w.replyDrafts()).processed,1);
 assert.match(db.prepare('SELECT body FROM reply_drafts').get().body,/https:\/\/example.org\/book/);
 assert.equal((await w.replyDrafts()).processed,0);
});
test('LinkedIn task requires actual known profile and eligible contact',()=>{
 const {db,c}=fixture();
 assert.throws(()=>addSocialTask(db,c.id,'https://evil.example/in/abc','Review'));
 addSocialTask(db,c.id,'https://www.linkedin.com/in/pat?foo=bar','Review profile manually');
 assert.equal(db.prepare('SELECT profile_url FROM social_tasks').get().profile_url,'https://www.linkedin.com/in/pat');
 suppress(db,c.email,'opt_out');assert.throws(()=>addSocialTask(db,c.id,'https://linkedin.com/in/pat','Review'));
});
const cfg={smtpHost:'smtp.example.org',smtpPort:465,smtpUser:'pilot@example.org',smtpPass:'password',imapHost:'imap.example.org',imapPort:993,imapUser:'pilot@example.org',imapPass:'password',sender:'pilot@example.org'};
test('SMTP config requires TLS and exact mailbox',()=>{
 const s=smtpSettings(cfg);assert.equal(s.smtp.secure,true);assert.equal(s.imap.secure,true);
 assert.equal(smtpSettings({...cfg,smtpPort:587}).smtp.requireTLS,true);
 assert.throws(()=>smtpSettings({...cfg,smtpPort:25}));assert.throws(()=>smtpSettings({...cfg,imapUser:'other@example.org'}));
});
test('SMTP provider authenticates both protocols, uses RFC message IDs, searches inbound',async()=>{
 let message,criteria,closed=0;
 class ImapFlow {
  constructor(){this.mailbox={uidValidity:55n};}
  async connect(){} async getMailboxLock(){return {release(){}}} async logout(){closed++}
  async search(c){criteria=c;return [1]}
  async fetchAll(){return [{uid:1,size:30,internalDate:new Date()}]}
  async fetchOne(){return {uid:1,source:Buffer.from('test source')}}
 }
 const deps={nodemailer:{createTransport:()=>({verify:async()=>true,sendMail:async options=>{message=options;return {accepted:[options.to],rejected:[],messageId:options.messageId}}})},ImapFlow,simpleParser:async()=>({from:{value:[{address:'pat@example.org'}]},text:'unsubscribe',messageId:'<reply@example.org>'})};
 const p=smtpProvider(cfg,deps);assert.equal((await p.profile()).emailAddress,cfg.sender);
 const sent=await p.send({to:'pat@example.org',from:cfg.sender,subject:'Test',body:'Hello'});
 assert.equal(sent.threadId,message.messageId);assert.match(sent.id,/^<.*@example.org>$/);
 await p.send({to:'pat@example.org',from:cfg.sender,subject:'Test',body:'Follow-up',threadId:sent.threadId,inReplyTo:sent.id});
 assert.equal(message.inReplyTo,sent.id);
 const reply=await p.inboundFrom('pat@example.org',new Date(Date.now()-1000).toISOString());
 assert.equal(criteria.from,'pat@example.org');assert.equal(reply[0].snippet,'unsubscribe');assert.equal(reply[0].id,'imap:INBOX:55:1');assert.equal(closed,2);
});
test('real SMTP libraries resolve',async()=>{
 for(const name of ['nodemailer','imapflow','mailparser'])assert.ok(await import(name));
});
