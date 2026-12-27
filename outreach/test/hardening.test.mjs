import test from 'node:test';
import assert from 'node:assert/strict';
import {openStore,putCompany,putContact,grantPermission,hasPermission,suppress,now} from '../store.mjs';
import {claimJob,finishJob,failJob,retryDead} from '../jobs.mjs';
import {sendingPolicy} from '../policy.mjs';
import {validateResearch,engine} from '../engine.mjs';
import {instrument,operations} from '../observability.mjs';
import {recordOutcome,insights} from '../advanced.mjs';
test('durable lease prevents duplicate processing; failure backs off and dead jobs require explicit retry',()=>{
 const db=openStore(':memory:');let time=Date.now();const clock=()=>time;
 let lease=claimJob(db,'research',1,{clock});assert.ok(lease);assert.equal(claimJob(db,'research',1,{clock}),null);
 assert.equal(failJob(db,'research',1,lease,{clock,maxAttempts:2}),true);assert.equal(claimJob(db,'research',1,{clock}),null);
 time+=61000;lease=claimJob(db,'research',1,{clock});assert.ok(lease);failJob(db,'research',1,lease,{clock,maxAttempts:2});
 assert.equal(db.prepare('SELECT state FROM jobs').get().state,'dead');assert.equal(claimJob(db,'research',1,{clock}),null);
 assert.equal(retryDead(db,'research',1),true);lease=claimJob(db,'research',1,{clock});assert.ok(lease);assert.equal(finishJob(db,'research',1,lease),true);
});
test('Zoho regular mailbox is blocked even with provider review; other provider requires current review',()=>{
 const approved={policyRequired:true,providerApproved:true,providerPolicyUrl:'https://example.org/policy',providerPolicyReviewedAt:now()};
 assert.equal(sendingPolicy({...approved,mailProvider:'smtp',smtpHost:'smtppro.zoho.in'}).allowed,false);
 assert.equal(sendingPolicy({policyRequired:true,mailProvider:'smtp',smtpHost:'smtp.example.org'}).allowed,false);
 assert.equal(sendingPolicy({...approved,mailProvider:'smtp',smtpHost:'smtp.example.org'}).allowed,true);
 assert.equal(sendingPolicy({...approved,providerPolicyReviewedAt:'2020-01-01'}).allowed,false);
});
test('evidence quote must be sourced; confidence is conservative',()=>{
 const source={url:'https://example.org/jobs',text:'We are hiring two enterprise sales managers.',title:'Jobs'};
 const raw={summary:'B2B team',fit:90,signal:99,signals:[{description:'Hiring',type:'hiring',url:source.url,quote:'hiring two enterprise sales managers'}]};
 const r=validateResearch(raw,[source],{strict:true});assert.equal(r.signal,35);assert.equal(r.signals[0].type,'hiring');assert.equal(r.reviewRequired,true);
 assert.throws(()=>validateResearch({...raw,signals:[{...raw.signals[0],quote:'Raised ten million dollars'}]},[source],{strict:true}));
});
test('documented permission expires and suppression prevents regrant',()=>{
 const db=openStore(':memory:');const co=putCompany(db,'ACME','example.org'),c=putContact(db,co.id,'Pat','CEO','pat@example.org');
 const evidence={basis:'consent',source:'Recipient explicitly requested details yesterday',expiresAt:new Date(Date.now()+86400000).toISOString()};
 grantPermission(db,c.id,evidence);assert.equal(hasPermission(db,c.id),true);db.prepare("UPDATE permissions SET expires_at='2020-01-01'").run();assert.equal(hasPermission(db,c.id),false);suppress(db,c.email,'optout');assert.throws(()=>grantPermission(db,c.id,evidence));
});
test('failing research does not starve later companies',async()=>{
 const db=openStore(':memory:');putCompany(db,'Bad','bad.example');putCompany(db,'Good','good.example');
 const work=engine(db,{batch:1},{search:async r=>{if(r.name==='Bad')throw Error('Unavailable');return [{url:'https://good.example',title:'Site',text:'B2B'}]},ai:async()=>({summary:'B2B',fit:80,signal:0,signals:[]})});
 assert.equal((await work.research()).failed,1);assert.equal((await work.research()).processed,1);assert.equal(db.prepare("SELECT score FROM companies WHERE name='Good'").get().score,52);
});
test('provider telemetry records success and failure without content',async()=>{
 const db=openStore(':memory:');const p=instrument(db,{search:async()=>['private'],ai:async()=>{throw Error('secret')}});
 await p.search();await assert.rejects(p.ai());const a=operations(db);assert.equal(a.usage.length,2);assert.equal(a.usage.reduce((n,r)=>n+r.successful,0),1);
 assert.ok(!JSON.stringify(a).includes('secret'));
});
test('outcome history prevents silent overwrites and attribution snapshot persists',()=>{
 const db=openStore(':memory:');const co=putCompany(db,'ACME','example.org'),c=putContact(db,co.id,'Pat','CEO','pat@example.org');
 db.prepare("INSERT INTO messages(contact_id,step,subject,body,status,sent_at) VALUES(?,0,'x','x','sent',?)").run(c.id,now());
 db.prepare('INSERT INTO attribution VALUES(?,?,?,?,?)').run(c.id,85,'hiring','A',now());
 db.prepare('UPDATE companies SET score=20').run();recordOutcome(db,c.id,'meeting');recordOutcome(db,c.id,'won',50000);recordOutcome(db,c.id,'won',50000);
 assert.equal(db.prepare('SELECT count(*) n FROM outcome_history').get().n,2);const result=insights(db);assert.equal(result.scores[0].cohort,'80–100');assert.equal(result.signals[0].cohort,'hiring');assert.equal(result.signals[0].revenue_per_contact_cents,50000);
});
