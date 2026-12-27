import { smtpProvider } from './smtp.mjs';
const timeout = 12_000;
export async function request(url, options = {}, { retry = true } = {}) {
  for (let attempt = 0; ; attempt++) {
    let response;
    try { response = await fetch(url,{...options,signal:AbortSignal.timeout(timeout)}); }
    catch { if (retry && attempt === 0) { await new Promise(r=>setTimeout(r,500)); continue; } throw new Error('Provider connection failed'); }
    if (response.ok) return response.json();
    if (retry && attempt === 0 && (response.status === 429 || response.status >= 500)) { await new Promise(r=>setTimeout(r,1000)); continue; }
    throw new Error('Provider HTTP ' + response.status);
  }
}
function need(v,name) { if(!v) throw new Error(name + ' is not configured'); return v; }
const post = (body, headers={})=>({method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
export function providers(c) {
  let access, expires=0;
  async function token() {
    if (access && Date.now()<expires) return access;
    const data=await request('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({client_id:need(c.googleId,'GOOGLE_CLIENT_ID'),client_secret:need(c.googleSecret,'GOOGLE_CLIENT_SECRET'),refresh_token:need(c.googleRefresh,'GOOGLE_REFRESH_TOKEN'),grant_type:'refresh_token'})});
    access=need(data.access_token,'Google access token'); expires=Date.now()+(Number(data.expires_in)-60)*1000; return access;
  }
  async function gmail(path, options={}, retry=true) { return request('https://gmail.googleapis.com/gmail/v1/users/me/'+path,{...options,headers:{...options.headers,authorization:'Bearer '+await token()}},{retry}); }
  async function verify(email) {
    const q=new URLSearchParams({email,api_key:need(c.hunter,'HUNTER_API_KEY')});
    const {data}=await request('https://api.hunter.io/v2/email-verifier?'+q);
    return data?.status==='valid' && data?.result !== 'undeliverable' && !data?.accept_all && !data?.disposable;
  }
  const base = {
    async search(company) {
      const data=await request('https://api.tavily.com/search',post({query:company.name+' '+company.domain+' company sales team hiring expansion product B2B customers',max_results:5,search_depth:'basic'},{authorization:'Bearer '+need(c.tavily,'TAVILY_API_KEY')}));
      return (data.results||[]).slice(0,5).map(x=>({url:String(x.url||'').slice(0,500),title:String(x.title||'').slice(0,300),text:String(x.content||'').slice(0,2200)})).filter(x=>/^https?:\/\//.test(x.url));
    },
    async ai(system,user) {
      let text;
      if(c.router) {
        const d=await request(c.router,post({provider:c.routerProvider,model:c.model,system_prompt:system,user_prompt:JSON.stringify(user),temperature:0},c.routerToken?{authorization:'Bearer '+c.routerToken}:{}));
        text=d.text;
      } else {
        const d=await request('https://api.openai.com/v1/chat/completions',post({model:c.model,messages:[{role:'system',content:system},{role:'user',content:JSON.stringify(user)}],response_format:{type:'json_object'},temperature:0},{authorization:'Bearer '+need(c.openai,'OPENAI_API_KEY')}));
        text=d.choices?.[0]?.message?.content;
      }
      if(typeof text!=='string') throw new Error('Empty AI output');
      return JSON.parse(text);
    },
    async discover(domain) {
      const q=new URLSearchParams({domain,department:'executive,sales,marketing',limit:'10',api_key:need(c.hunter,'HUNTER_API_KEY')});
      const {data}=await request('https://api.hunter.io/v2/domain-search?'+q);
      return (data?.emails||[]).filter(e=>e.type==='personal' && /founder|chief revenue|chief executive|\bceo\b|\bcro\b|head of (sales|growth)|vp (of )?sales|sales director|revenue operations/i.test(e.position||'')).slice(0,2).map(e=>({name:[e.first_name,e.last_name].filter(Boolean).join(' '),role:e.position,email:e.value}));
    }, verify,
    profile:()=>gmail('profile'),
    thread:id=>gmail('threads/'+encodeURIComponent(id)+'?format=metadata'),
    async inboundFrom(email,since) {
      const q=new URLSearchParams({q:'from:'+email+' after:'+Math.floor(Date.parse(since)/1000),maxResults:'100'});
      const list=await gmail('messages?'+q);
      if(list.nextPageToken) throw new Error('Inbound messages require manual review');
      return Promise.all((list.messages||[]).map(x=>gmail('messages/'+encodeURIComponent(x.id)+'?format=metadata')));
    },
    async bounces() {
      const q=new URLSearchParams({q:'newer_than:30d {from:mailer-daemon from:postmaster}',maxResults:'100'});
      const list=await gmail('messages?'+q);
      if(list.nextPageToken) throw new Error('Bounce inbox requires manual review: more than 100 results');
      return Promise.all((list.messages||[]).map(x=>gmail('messages/'+encodeURIComponent(x.id)+'?format=full')));
    },
    async send({to,subject,body,threadId,inReplyTo,from}) {
      const safe = s => {if(/[\r\n]/.test(s)) throw new Error('Invalid mail header'); return s;};
      const encoded='=?UTF-8?B?'+Buffer.from(safe(subject)).toString('base64')+'?=';
      const headers=['From: '+safe(from),'To: '+safe(to),'Subject: '+encoded,'MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64'];
      if(inReplyTo) headers.push('In-Reply-To: '+safe(inReplyTo),'References: '+safe(inReplyTo));
      const raw=Buffer.from(headers.join('\r\n')+'\r\n\r\n'+Buffer.from(body).toString('base64').match(/.{1,76}/g).join('\r\n')).toString('base64url');
      return gmail('messages/send',post({raw,...(threadId?{threadId}:{})}),false);
    },
    async sheetRead() { const url='https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(need(c.sheetsId,'NEYVRO_SHEETS_ID'))+'/values/'+encodeURIComponent(c.sheetsInput); return (await request(url,{headers:{authorization:'Bearer '+await token()}})).values||[]; },
    async sheetWrite(values) { const url='https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(need(c.sheetsId,'NEYVRO_SHEETS_ID'))+'/values/'+encodeURIComponent(c.sheetsReport)+'?valueInputOption=RAW'; return request(url,{method:'PUT',headers:{authorization:'Bearer '+await token(),'content-type':'application/json'},body:JSON.stringify({majorDimension:'ROWS',values})}); },
    async crm(payload,key) { const url=new URL(need(c.crmUrl,'NEYVRO_CRM_WEBHOOK_URL')); if(url.protocol!=='https:')throw new Error('CRM webhook must use HTTPS'); const response=await fetch(url,{...post(payload,{authorization:'Bearer '+need(c.crmToken,'NEYVRO_CRM_WEBHOOK_TOKEN'),'idempotency-key':key}),signal:AbortSignal.timeout(timeout),redirect:'error'}); if(!response.ok)throw new Error('CRM webhook failed: '+response.status); },
    async notify(message) {
      if(c.slack) { const response=await fetch(c.slack,{...post({text:message}),signal:AbortSignal.timeout(timeout)}); if(!response.ok) throw new Error('Slack notification failed'); }
    }
  };
  return c.mailProvider==='smtp'?{...base,...smtpProvider(c)}:base;
}
