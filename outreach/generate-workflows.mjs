import { writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
const stages=[
 ['01-research-qualification','Research and qualification',60,['research']],
 ['02-contact-discovery','Contact discovery',60,['discover']],
 ['03-email-outreach','Draft and send',15,['drafts','send']],
 ['04-followup-engine','Follow-up drafts',60,['followups']],
 ['05-reply-intelligence','Reply intelligence',10,['replies']],
 ['06-reply-drafts','Reviewable reply drafts',30,['replyDrafts']],
 ['07-integrations','Sheets and CRM sync',60,['sheets','crm']],
];
for(const [filename,title,minutes,steps] of stages) {
  if(process.argv.includes('--new-only')&&!filename.startsWith('06-')&&!filename.startsWith('07-'))continue;
  const nodes=[
    {name:'Manual Trigger',type:'n8n-nodes-base.manualTrigger',typeVersion:1,parameters:{},position:[0,0]},
    {name:'Schedule Trigger',type:'n8n-nodes-base.scheduleTrigger',typeVersion:1.3,parameters:{rule:{interval:[{field:'minutes',minutesInterval:minutes}]}},position:[0,180]},
    ...steps.map((step,i)=>({name:'Neyvro '+step,type:'n8n-nodes-base.httpRequest',typeVersion:4.2,position:[280+i*250,80],parameters:{method:'POST',url:'http://127.0.0.1:8790/run/'+step,authentication:'genericCredentialType',genericAuthType:'httpHeaderAuth',options:{timeout:600000}}})),
  ].map(n=>({...n,id:randomUUID()}));
  const connect=name=>({main:[[{node:name,type:'main',index:0}]]});
  const connections={'Manual Trigger':connect(nodes[2].name),'Schedule Trigger':connect(nodes[2].name)};
  for(let i=2;i<nodes.length-1;i++) connections[nodes[i].name]=connect(nodes[i+1].name);
  writeFileSync(new URL('./workflows/'+filename+'.json',import.meta.url),JSON.stringify({name:'Neyvro — '+title,nodes,connections,active:false,settings:{executionOrder:'v1',saveDataErrorExecution:'none',saveDataSuccessExecution:'none',saveManualExecutions:false,timezone:'UTC'},pinData:{}},null,2)+'\n');
}
