export function config(env = process.env) {
  const int = (key, fallback, max) => {
    const n = Number(env[key] || fallback);
    if (!Number.isInteger(n) || n < 1 || n > max) throw new Error('Invalid ' + key);
    return n;
  };
  return {
    db: env.NEYVRO_DB || 'outreach-data/outreach.sqlite',
    port: int('NEYVRO_PORT', 8790, 65535), host: env.NEYVRO_HOST || '127.0.0.1',
    token: env.NEYVRO_API_TOKEN || '', live: env.NEYVRO_SEND_ENABLED === 'true',
    daily: int('NEYVRO_DAILY_LIMIT', 10, 20), batch: int('NEYVRO_BATCH_SIZE', 5, 10),
    minScore: int('NEYVRO_MIN_SCORE', 70, 100),
    tavily: env.TAVILY_API_KEY, hunter: env.HUNTER_API_KEY,
    openai: env.OPENAI_API_KEY, model: env.NEYVRO_MODEL || 'gpt-4o-mini',
    router: env.NEYVRO_LLM_ROUTER_URL, routerProvider: env.NEYVRO_LLM_PROVIDER || 'openai',
    routerToken: env.NEYVRO_LLM_ROUTER_TOKEN,
    googleId: env.GOOGLE_CLIENT_ID, googleSecret: env.GOOGLE_CLIENT_SECRET, googleRefresh: env.GOOGLE_REFRESH_TOKEN,
    sender: env.NEYVRO_SENDER_EMAIL, address: env.NEYVRO_POSTAL_ADDRESS, senderName: env.NEYVRO_SENDER_NAME || 'Ankit Pandey',
    slack: env.SLACK_WEBHOOK_URL, product: env.NEYVRO_PRODUCT || 'Neyvro helps B2B sales teams identify buying signals, prioritize relevant accounts and understand decision-makers.',
  };
}
