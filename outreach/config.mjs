export function config(env = process.env) {
  const int = (key, fallback, max) => {
    const n = Number(env[key] || fallback);
    if (!Number.isInteger(n) || n < 1 || n > max) throw new Error('Invalid ' + key);
    return n;
  };
  const mailProvider=env.NEYVRO_MAIL_PROVIDER||'gmail';
  if(!['gmail','smtp'].includes(mailProvider)) throw new Error('NEYVRO_MAIL_PROVIDER must be gmail or smtp');
  return {
    db: env.NEYVRO_DB || 'outreach-data/outreach.sqlite',
    port: int('NEYVRO_PORT', 8790, 65535), host: env.NEYVRO_HOST || '127.0.0.1',
    token: env.NEYVRO_API_TOKEN || '', live: env.NEYVRO_SEND_ENABLED === 'true',
    policyRequired:true,providerApproved:env.NEYVRO_PROVIDER_APPROVED==='true',providerPolicyUrl:env.NEYVRO_PROVIDER_POLICY_URL,providerPolicyReviewedAt:env.NEYVRO_PROVIDER_POLICY_REVIEWED_AT,structuredPermission:true,strictEvidence:true,qualityCheck:true,refreshDays:int('NEYVRO_RESEARCH_REFRESH_DAYS',14,90),
    operatorToken:env.NEYVRO_OPERATOR_TOKEN||'',viewerToken:env.NEYVRO_VIEWER_TOKEN||'',workerToken:env.NEYVRO_WORKER_TOKEN||'',
    pilotOnly:env.NEYVRO_PILOT_ONLY!=='false',pilotRecipients:(env.NEYVRO_PILOT_RECIPIENTS||'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean),
    daily: int('NEYVRO_DAILY_LIMIT', 10, 20), batch: int('NEYVRO_BATCH_SIZE', 5, 10),
    minScore: int('NEYVRO_MIN_SCORE', 70, 100),
    tavily: env.TAVILY_API_KEY, hunter: env.HUNTER_API_KEY,
    openai: env.OPENAI_API_KEY, model: env.NEYVRO_MODEL || 'gpt-4o-mini',
    router: env.NEYVRO_LLM_ROUTER_URL, routerProvider: env.NEYVRO_LLM_PROVIDER || 'openai',
    routerToken: env.NEYVRO_LLM_ROUTER_TOKEN,
    googleId: env.GOOGLE_CLIENT_ID, googleSecret: env.GOOGLE_CLIENT_SECRET, googleRefresh: env.GOOGLE_REFRESH_TOKEN,
    sender: env.NEYVRO_SENDER_EMAIL, address: env.NEYVRO_POSTAL_ADDRESS, senderName: env.NEYVRO_SENDER_NAME || 'Ankit Pandey',
    mailProvider, smtpHost:env.SMTP_HOST, smtpPort:int('SMTP_PORT',465,65535),smtpUser:env.SMTP_USER,smtpPass:env.SMTP_PASS,imapHost:env.IMAP_HOST,imapPort:int('IMAP_PORT',993,65535),imapUser:env.IMAP_USER,imapPass:env.IMAP_PASS,imapFolder:env.IMAP_FOLDER||'INBOX',
    sheetsId:env.NEYVRO_SHEETS_ID,sheetsInput:env.NEYVRO_SHEETS_INPUT||'Companies!A1:E10001',sheetsReport:env.NEYVRO_SHEETS_REPORT||'Neyvro Metrics!A1:B100',crmUrl:env.NEYVRO_CRM_WEBHOOK_URL,crmToken:env.NEYVRO_CRM_WEBHOOK_TOKEN,bookingUrl:env.NEYVRO_BOOKING_URL,experiment:env.NEYVRO_AB_TEST==='true',
    slack: env.SLACK_WEBHOOK_URL, product: env.NEYVRO_PRODUCT || 'Neyvro helps B2B sales teams identify buying signals, prioritize relevant accounts and understand decision-makers.',
  };
}
