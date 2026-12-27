import { readdirSync,readFileSync,writeFileSync,mkdirSync } from 'node:fs';
const root=new URL('./workflows/',import.meta.url),out=new URL('./compose-workflows/',import.meta.url);
mkdirSync(out,{recursive:true});
for(const name of readdirSync(root).filter(x=>x.endsWith('.json'))){
  const workflow=JSON.parse(readFileSync(new URL(name,root),'utf8'));
  workflow.active=false;
  for(const n of workflow.nodes)if(n.type==='n8n-nodes-base.httpRequest')n.parameters.url=n.parameters.url.replace('http://127.0.0.1:8790','http://worker:8790');
  writeFileSync(new URL(name,out),JSON.stringify(workflow,null,2)+'\n');
}
console.log('Prepared offline workflow files for Compose; import them from /workflows or through the UI.');
