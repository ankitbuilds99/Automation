# Neyvro Outreach — n8n pilot

**Policy:** regular Zoho Mail does not permit automated outreach; its sender is now blocked. See [hardening and migration notes](HARDENING.md).

**Zoho Mail / SMTP / Docker setup:** see [DEPLOY-ZOHO.md](DEPLOY-ZOHO.md). Seven workflows now include optional reply drafts and integrations; the dashboard is at the worker root URL. Gmail remains supported. The default live pilot also requires NEYVRO_PILOT_RECIPIENTS with owned test recipients.

A separate outbound module for the existing Relayo repository. The seven n8n workflows schedule the worker stages; the Node worker owns all sensitive operations and shares a persistent SQLite database. This avoids using Google Sheets as a non-transactional send queue. Google Sheets can be used for CSV import/export; there is optional prospect import and aggregate report sync through the Sheets API; CSV remains available. The existing support workflows remain separate.

## Prerequisites

- Node.js 24 (uses built-in SQLite and fetch; no additional npm dependencies for the worker).
- n8n with Schedule Trigger and HTTP Request nodes, reachable from the worker's network.
- Tavily and Hunter API keys, plus OpenAI API key or a correctly configured existing LLM router.
- Dedicated Gmail/Google Workspace mailbox; OAuth client and refresh token granted Gmail read-only and send scopes. Use Google's OAuth consent process for your account and store refresh tokens locally. Gmail may require app verification for broader use. Do not paste credentials in workflow JSON or chat. Do not use the same mailbox with the existing auto-reply handler.
- Business sender identity/postal address, authenticated domain and documented authorization or other applicable permission for each recipient.

## Setup (~15 minutes once credentials are available)

```sh
cp outreach/.env.example outreach/.env
chmod 600 outreach/.env
# Generate a strong API token, then paste it into NEYVRO_API_TOKEN locally.
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
# Fill the remaining settings in outreach/.env. Leave SEND_ENABLED=false.
npm run outreach:serve
```

The worker binds only to loopback by default. Use a trusted private network if n8n is containerized (e.g. a private Docker network with a worker service and URL http://worker:8790); set NEYVRO_HOST accordingly and replace the URL in every HTTP node. Do not expose this service or the existing LLM webhook to the public internet. For n8n Cloud use an authenticated HTTPS private gateway; localhost points to the n8n host, not your laptop.

Import all seven files from `outreach/workflows/` into n8n. In n8n create one **Header Auth** credential: Name `Authorization`, Value `Bearer <NEYVRO_API_TOKEN>`. Select it on every HTTP Request node. Edit the URL if necessary. Leave schedules disabled while testing. Start each by Manual Trigger in numbered order; 03 has two HTTP nodes, first draft then send. Sending is disabled by default even when that workflow runs. Some stages may return zero until the prior stage or manual approval has completed.

Optional: set NEYVRO_LLM_ROUTER_URL to the existing provider router's secured production webhook, and set provider, model and optional gateway token. The legacy router itself does not enforce this token; put it behind an authenticating proxy before using it. The default uses OpenAI directly.

## Daily use

1. Export a Google Sheet to CSV, or fill the template. Headers: company,website,name,role,email. Only company and website are required. Remove example row and use companies genuinely relevant to the product.
2. Import: `npm run outreach -- import /path/prospects.csv`. Repeated imports preserve existing contact status. Company domains and normalized addresses are unique.
3. Run workflows 01 and 02. Research captures evidence links, calculates a heuristic 65% fit + 35% signal score, and discovers up to two relevant professional contacts per company through Hunter. Search evidence is untrusted; human review is required. Imported contacts can be verified with `npm run outreach -- verify CONTACT_ID`.
4. Review prospects: `npm run outreach -- contacts`. Document the source and lawful permission for each intended recipient: `npm run outreach -- eligible CONTACT_ID consent YYYY-MM-DD "Actual permission and its source/date"`. Never use fabricated permission. An eligible contact still needs verification. Imported contacts need qualifying research too.
5. Run workflow 03 to generate drafts; inspect the exact body and footer with `npm run outreach -- drafts`. Approve each message individually with `npm run outreach -- approve MESSAGE_ID` or cancel with `npm run outreach -- reject MESSAGE_ID`. Approvals apply only to stored drafts. No edits are generated at send time. Manually assess factual accuracy, relevance, tone, required disclosures and authorization.
6. Only with an approved provider that explicitly permits the intended use, first test with your own controlled recipient(s). Set NEYVRO_SEND_ENABLED=true, restart worker, and execute 03 again. Only approved, verified, eligible messages pass. Initial and follow-up attempts share a daily UTC limit (default 10, configurable up to 20), not a promise of provider deliverability.
7. Workflow 04 makes at most two follow-up drafts, after three days and then four more days, only if no reply is detected. Each requires fresh approval; workflow 03 sends approved follow-ups in the original thread. Worker checks both Gmail thread and inbound messages from the contact before a follow-up.
8. Workflow 05 polls responses, stops sequences before AI classification, suppresses opt-outs and recognized delivery failures, and optionally alerts Slack about interested/question/objection replies. Draft replies are deliberately not sent automatically. Review Gmail for unusual opt-outs, replies from alternate addresses and nonstandard bounce formats.
9. Activate the schedules after the test. The worker runs one stage at a time; overlapping runs return 409 and can wait until the next scheduled tick. Run a stage manually if necessary.

## Operating commands

```sh
npm run outreach -- metrics
npm run outreach -- export /path/campaign-results.csv
npm run outreach -- events
npm run outreach -- suppress someone@example.com "opt-out"
npm run outreach -- pause
npm run outreach -- resume
npm run outreach -- uncertain
# Only after stopping the worker and checking Gmail Sent:
npm run outreach -- cancel-uncertain MESSAGE_ID reviewed
```

Pause stops future send claims; it cannot recall an already in-flight request. If live sending must stop immediately, also deactivate n8n schedules and stop the worker. An interrupted/uncertain send is never retried automatically. Review Gmail Sent manually; cancel-uncertain moves the contact to manual review, rather than automatically resending. Database backups contain personal data; keep them encrypted and access-restricted. Use a single worker instance and protect the SQLite file and n8n credentials. CSV exports escape formula-like values; they still contain personal data. Do not share exports publicly.

## Validation and known limitations

Run `npm run test:outreach`. Tests mock all external providers, test state transitions and validate workflow JSON graph references. They do not prove remote API credentials, n8n import compatibility, actual delivery or production behavior. This is an internal pilot: generic CRM webhook but no provider-specific CRM adapter, local dashboard but no multi-tenant dashboard, no inbox placement testing, no automatic meetings, no provider-wide compliance certification, descriptive A/B reporting but no automatic optimization, and no fully automatic replies. Reply detection relies on Gmail and cannot reliably detect a sender using a different address; bounce parsing handles standard DSN fields; review unusual cases manually. A positive signal score is not proof of purchase intent. Verify all source claims and comply with recipient country rules, Gmail policies and opt-outs before touching live sending. This is not a mass-mail or mailbox rotation tool.

The legacy Discord workflow no longer contains a literal Authorization value in the working tree. Set DISCORD_BOT_TOKEN in the existing n8n instance (or move it to a proper n8n credential). Revoke and rotate the previously committed token immediately; this change does not purge Git history. Audit the rest of the legacy workflows before exposing them publicly.
