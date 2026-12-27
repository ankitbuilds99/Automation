import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync,readdirSync } from 'node:fs';
import { openStore,putCompany,putContact,markEligible,approve,suppress,setPaused,now,metrics } from '../store.mjs';
import { engine,validateResearch,validateDraft } from '../engine.mjs';
import { parseCsv,toCsv } from '../csv.mjs';
const OLD='2020-01-01T00:00:00.000Z';
function fixture({live=true,daily=10}={}) {
  const db=openStore(':memory:');
  const c={live,daily,batch:10,minScore:60,sender:'founder@example.com',senderName:'Ankit',address:'Example business address',product:'Neyvro'};
  let sends=0, incoming=[], bounceMessages=[];
  const p={
    search:async()=>[{url:'https://example.org/jobs',title:'Jobs',text:'Hiring B2B sales'}],
    ai:async(system,user)=>system.includes('public business')?{summary:'B2B team',fit:90,signal:80,signals:[{description:'Sales hiring',url:'https://example.org/jobs'}]}:system.includes('Classify')?{classification:'interested'}:{subject:user.previous?.subject||'Sales team',body:'Hi Pat, could sales opportunity prioritization help your team?'},
    discover:async()=>[{name:'Pat',role:'Founder',email:'pat@example.org'}],
    verify:async()=>true, profile:async()=>({emailAddress:c.sender}),bounces:async()=>bounceMessages,
    send:async({threadId,inReplyTo})=>{sends++;if(threadId)assert.equal(inReplyTo,'<original@example.com>');return {id:'sent-'+sends,threadId:threadId||'thread-1'};},
    thread:async()=>({messages:[{id:'sent-1',labelIds:['SENT'],payload:{headers:[{name:'Message-ID',value:'<original@example.com>'}]}},...incoming]}),
    notify:async()=>{}, inboundFrom:async()=>[],
  };
  const work=engine(db,c,p);
  return {db,c,p,work,sendCount:()=>sends,reply:m=>incoming.push(m),bounce:m=>bounceMessages.push(m)};
}
async function ready(f) {
  putCompany(f.db,'Example','example.org');
  assert.deepEqual(await f.work.research(),{processed:1,failed:0});
  assert.deepEqual(await f.work.discover(),{processed:1,failed:0});
  assert.equal((await f.work.drafts()).processed,0);
  const person=f.db.prepare('SELECT * FROM contacts').get();
  markEligible(f.db,person.id,'Documented consent from trade event');
  assert.equal((await f.work.drafts()).processed,1);
  const m=f.db.prepare('SELECT * FROM messages').get();
  return {person,m};
}
test('full journey: research, dedup, manual approval, send, follow-up and reply',async()=>{
  const f=fixture();const {person,m}=await ready(f);
  assert.equal((await f.work.discover()).processed,0);
  assert.equal((await f.work.send()).sent,0);
  approve(f.db,m.id);
  assert.equal((await f.work.send()).sent,1);
  assert.equal((await f.work.send()).sent,0);
  f.db.prepare('UPDATE contacts SET next_at=? WHERE id=?').run(OLD,person.id);
  assert.equal((await f.work.followups()).processed,1);
  const second=f.db.prepare('SELECT * FROM messages WHERE step=1').get();
  approve(f.db,second.id);
  assert.equal((await f.work.send()).sent,1);
  assert.equal(f.sendCount(),2);
  f.reply({id:'reply1',labelIds:['INBOX'],snippet:'Interested in demo',payload:{headers:[]}});
  assert.equal((await f.work.replies()).processed,1);
  assert.equal(f.db.prepare('SELECT status FROM contacts').get().status,'replied');
  assert.equal(metrics(f.db).interested,1);
});
test('disabled and pause mode prevent sends',async()=>{
  const f=fixture({live:false});const {m}=await ready(f);approve(f.db,m.id);
  assert.equal((await f.work.send()).disabled,true);
  f.c.live=true;setPaused(f.db,true);assert.equal((await f.work.send()).disabled,true);
  assert.equal(f.sendCount(),0);
});
test('suppression and stale verification block sending',async()=>{
  const f=fixture();const {person,m}=await ready(f);approve(f.db,m.id);
  f.db.prepare('UPDATE contacts SET verified_at=?').run(OLD);
  assert.equal((await f.work.send()).sent,0);
  f.db.prepare('UPDATE contacts SET verified_at=?').run(now());
  suppress(f.db,person.email,'opt_out');assert.equal((await f.work.send()).sent,0);
  assert.equal(f.db.prepare('SELECT status FROM messages').get().status,'cancelled');
});
test('reply before approved follow-up cancels the draft',async()=>{
  const f=fixture();const {person,m}=await ready(f);approve(f.db,m.id);await f.work.send();
  f.db.prepare('UPDATE contacts SET next_at=? WHERE id=?').run(OLD,person.id);
  await f.work.followups();approve(f.db,f.db.prepare('SELECT id FROM messages WHERE step=1').get().id);
  f.reply({id:'optout',labelIds:['INBOX'],snippet:'Please unsubscribe',payload:{headers:[]}});
  assert.equal((await f.work.send()).sent,0);
  assert.equal(f.db.prepare('SELECT status FROM contacts').get().status,'suppressed');
  assert.equal(f.sendCount(),1);
});
test('uncertain send is not retried',async()=>{
  const f=fixture();const {m}=await ready(f);approve(f.db,m.id);
  let attempts=0;f.p.send=async()=>{attempts++;throw Error('Timeout');};
  assert.equal((await f.work.send()).failed,1);
  assert.equal(f.db.prepare('SELECT status FROM messages').get().status,'uncertain');
  await f.work.send();assert.equal(attempts,1);
});
test('daily cap includes previous attempts',async()=>{
  const f=fixture({daily:1});const {person,m}=await ready(f);approve(f.db,m.id);await f.work.send();
  f.db.prepare('UPDATE contacts SET next_at=? WHERE id=?').run(OLD,person.id);
  await f.work.followups();approve(f.db,f.db.prepare('SELECT id FROM messages WHERE step=1').get().id);
  assert.equal((await f.work.send()).sent,0);
  assert.equal(f.sendCount(),1);
});
test('bounce DSN suppresses a sent prospect',async()=>{
  const f=fixture();const {person,m}=await ready(f);approve(f.db,m.id);await f.work.send();
  f.bounce({id:'bounce',payload:{headers:[{name:'From',value:'mailer-daemon@example.com'}],body:{data:Buffer.from('Final-Recipient: rfc822; '+person.email).toString('base64url')}}});
  await f.work.replies();assert.equal(f.db.prepare('SELECT status FROM contacts').get().status,'suppressed');
});
test('AI output, email, CSV and workflow graph validations',()=>{
  assert.throws(()=>validateResearch({summary:'x',fit:80,signal:80,signals:[{description:'x',url:'https://invented.test'}]},[]));
  assert.throws(()=>validateDraft({subject:'Hi\nBcc:x',body:'test'}));
  const db=openStore(':memory:');const company=putCompany(db,'Example','example.org');
  assert.throws(()=>putContact(db,company.id,'Pat','Lead','bad'));
  assert.deepEqual(parseCsv('company,website\r\n"ACME, Inc",example.org\r\n'),[{company:'ACME, Inc',website:'example.org'}]);
  assert.match(toCsv([{name:'=1+1'}]),/'=1\+1/);
  for(const name of readdirSync(new URL('../workflows/',import.meta.url))) {
    const w=JSON.parse(readFileSync(new URL('../workflows/'+name,import.meta.url),'utf8'));
    assert.equal(w.active,false);
    const names=new Set(w.nodes.map(n=>n.name));
    for(const [source,c] of Object.entries(w.connections)) {
      assert.ok(names.has(source));for(const output of c.main)for(const edge of output)assert.ok(names.has(edge.node));
    }
    for(const n of w.nodes.filter(n=>n.type.endsWith('httpRequest')))assert.equal(n.parameters.genericAuthType,'httpHeaderAuth');
  }
});
test('pilot allowlist blocks non-test recipients',async()=>{
 const f=fixture();const {m}=await ready(f);approve(f.db,m.id);
 f.c.pilotOnly=true;f.c.pilotRecipients=['owned@example.org'];
 assert.equal((await f.work.send()).sent,0);assert.equal(f.sendCount(),0);
 f.c.pilotRecipients=['pat@example.org'];
 assert.equal((await f.work.send()).sent,1);
});
