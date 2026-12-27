import { randomUUID } from 'node:crypto';
import { normalizeEmail,validEmail } from './store.mjs';

export function smtpSettings(c) {
  if(!c.smtpHost||!c.imapHost||!c.smtpUser||!c.smtpPass||!c.imapUser||!c.imapPass) throw new Error('Configure SMTP and IMAP host, username and app passwords');
  if(normalizeEmail(c.smtpUser)!==normalizeEmail(c.sender)||normalizeEmail(c.imapUser)!==normalizeEmail(c.sender)||!validEmail(c.sender)) throw new Error('Use one dedicated mailbox address for SMTP, IMAP and sender');
  if(![465,587].includes(c.smtpPort)||c.imapPort!==993) throw new Error('Require SMTP TLS on 465/587 and IMAP TLS on 993');
  return {smtp:{host:c.smtpHost,port:c.smtpPort,secure:c.smtpPort===465,requireTLS:c.smtpPort===587,auth:{user:c.smtpUser,pass:c.smtpPass},connectionTimeout:15000,greetingTimeout:15000,socketTimeout:30000,tls:{minVersion:'TLSv1.2',rejectUnauthorized:true}},imap:{host:c.imapHost,port:c.imapPort,secure:true,auth:{user:c.imapUser,pass:c.imapPass},logger:false,connectionTimeout:15000,greetingTimeout:15000,socketTimeout:30000,tls:{minVersion:'TLSv1.2',rejectUnauthorized:true}}};
}
export function imapMessage(message,validity,mailbox,parsed) {
  const from=parsed.from?.value?.[0]?.address||'';
  const snippet=String(parsed.text||'').slice(0,2000);
  // DSN MIME fields are preserved in the raw source for the engine's standard bounce parser.
  return {id:'imap:'+mailbox+':'+String(validity)+':'+message.uid,labelIds:[],snippet,payload:{headers:[{name:'From',value:from},{name:'Message-ID',value:parsed.messageId||''}],body:{data:Buffer.from(message.source).toString('base64url')}}};
}
export function smtpProvider(c,dependencies) {
  let initialized;
  async function init() {
    if(!initialized) initialized=(async()=>{
      const settings=smtpSettings(c);
      const deps=dependencies||{nodemailer:(await import('nodemailer')).default,ImapFlow:(await import('imapflow')).ImapFlow,simpleParser:(await import('mailparser')).simpleParser};
      return {transport:deps.nodemailer.createTransport(settings.smtp),settings,deps};
    })();
    return initialized;
  }
  async function withInbox(fn) {
    const {settings,deps}=await init();
    const client=new deps.ImapFlow(settings.imap);
    let lock;
    try {
      await client.connect();
      lock=await client.getMailboxLock(c.imapFolder||'INBOX',{readOnly:true});
      return await fn(client,deps);
    } finally {
      lock?.release();
      try {await client.logout();}catch {client.close();}
    }
  }
  async function search(criteria,accept,since) {
    return withInbox(async(client,{simpleParser})=>{
      const ids=await client.search(criteria,{uid:true});
      if(!Array.isArray(ids)) throw new Error('IMAP search failed');
      if(ids.length>100) throw new Error('IMAP search exceeds 100 messages: review inbox before resuming');
      if(!ids.length)return [];
      const validity=client.mailbox.uidValidity;
      if(validity==null)throw new Error('Missing IMAP UID validity');
      const messages=await client.fetchAll(ids,{uid:true,size:true,internalDate:true},{uid:true});
      if(messages.length!==ids.length) throw new Error('IMAP inbox changed during read');
      const out=[];
      for(const m of messages) {
        if(since&&m.internalDate&&new Date(m.internalDate)<new Date(since))continue;
        if(m.size>2_000_000) throw new Error('Oversized IMAP message requires manual review');
        const full=await client.fetchOne(m.uid,{uid:true,source:true},{uid:true});
        if(!full?.source) throw new Error('IMAP message unavailable');
        const parsed=await simpleParser(full.source,{skipHtmlToText:false,skipTextToHtml:true});
        if(accept(parsed))out.push(imapMessage(full,validity,c.imapFolder||'INBOX',parsed));
      }
      return out;
    });
  }
  return {
    async profile() {
      const {transport}=await init();await transport.verify();
      await withInbox(async()=>true);
      return {emailAddress:c.sender};
    },
    // SMTP has no Gmail thread object. Use persisted RFC message ID for threading;
    // actual inbound detection is via the mailbox search, never inferred from this stub.
    async thread(id) {if(!/^<[^<>\r\n]+>$/.test(id)) throw new Error('Invalid SMTP message ID');return {messages:[{id,labelIds:['SENT'],payload:{headers:[{name:'Message-ID',value:id}]}}]};},
    async inboundFrom(email,since) {
      if(!validEmail(email)||!Number.isFinite(Date.parse(since)))throw new Error('Invalid IMAP query');
      return search({from:email,since:new Date(since)},p=>normalizeEmail(p.from?.value?.[0]?.address)===normalizeEmail(email),since);
    },
    async bounces() {
      const since=new Date(Date.now()-30*86400000);
      return search({since,or:[{from:'mailer-daemon'},{from:'postmaster'}]},p=>/mailer-daemon|postmaster/i.test(p.from?.value?.[0]?.address||''),since);
    },
    async send({to,from,subject,body,threadId,inReplyTo}) {
      if(normalizeEmail(from)!==normalizeEmail(c.sender)||!validEmail(to)||/[\r\n]/.test(subject))throw new Error('Invalid SMTP envelope');
      const {transport}=await init();
      const messageId='<'+randomUUID()+'@'+c.sender.split('@')[1]+'>';
      const result=await transport.sendMail({from,to,subject,text:body,messageId,...(inReplyTo?{inReplyTo,references:inReplyTo}:{})});
      if(!result.accepted?.some(x=>normalizeEmail(x)===normalizeEmail(to))||result.rejected?.length)throw new Error('SMTP acceptance uncertain or rejected');
      return {id:result.messageId||messageId,threadId:threadId||messageId};
    }
  };
}
