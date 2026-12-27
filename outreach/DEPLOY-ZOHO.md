# Zoho + n8n self-hosted deployment — draft/read-only

**Policy update:** [Zoho Mail usage policy](https://www.zoho.com/mail/help/usage-policy.html) prohibits automated and marketing emails. Do not activate automated sending using regular Zoho Mail. The worker now blocks known Zoho Mail hostnames even if the send flag is enabled. Use Zoho only for permitted business correspondence and verify whether mailbox access and processing are allowed. Use a separately approved provider for automated sending; a low sending volume does not override provider policy.

Recommended pilot: an Ubuntu VPS with Docker Engine and Compose, SSH keys, a firewall, and a dedicated Zoho mailbox. Use a private SSH tunnel initially (no public n8n or outreach dashboard). A reverse proxy with TLS can be configured later. The server hostname, SSH authorization and account credentials have not been supplied, so this is a reproducible deployment package, not a deployed service.

## 1. Clone and prepare

```sh
git clone --branch neyvro-sales-automation https://github.com/ankitbuilds99/Automation.git
cd Automation
cp outreach/.env.example outreach/.env
chmod 600 outreach/.env
node outreach/prepare-compose.mjs
# Run twice to generate independent API and n8n encryption keys.
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Put the first secret under NEYVRO_API_TOKEN, the second under N8N_ENCRYPTION_KEY in outreach/.env. Do not share either in chat. Set N8N_IMAGE to an explicit tested release tag before Compose will start. Generate distinct random tokens for admin and worker; use the worker token in n8n.

## 2. Zoho Mail configuration

In Zoho Mail account settings, enable IMAP access if the account/plan permits it. Check the incoming/outgoing server configuration shown for your account and data centre; paid organization users often use different hostnames from personal users. The US examples below are **not assumed to apply to an India-hosted account**.

- [Zoho SMTP docs](https://www.zoho.com/mail/help/zoho-smtp.html): example paid org SMTP host smtppro.zoho.com, SSL 465 or STARTTLS 587.
- [Zoho IMAP docs](https://www.zoho.com/mail/help/imap-access.html): use account-specific IMAP hostname and SSL port 993.
- If two-factor authentication is enabled, create an app-specific password through Zoho account security. Enter it locally in the server .env; do not commit it.
- Use a dedicated test mailbox and an authorized recipient. Check provider terms and your domain authentication.

```dotenv
NEYVRO_MAIL_PROVIDER=smtp
SMTP_HOST=your-zoho-smtp-host
SMTP_PORT=465
SMTP_USER=your-full-mailbox-address
SMTP_PASS=your-app-password
IMAP_HOST=your-zoho-imap-host
IMAP_PORT=993
IMAP_USER=your-full-mailbox-address
IMAP_PASS=your-app-password
NEYVRO_SENDER_EMAIL=your-full-mailbox-address
NEYVRO_SENDER_NAME=Ankit Pandey
NEYVRO_POSTAL_ADDRESS="Your actual business postal address"
NEYVRO_SEND_ENABLED=false
NEYVRO_PILOT_ONLY=true
NEYVRO_PILOT_RECIPIENTS=your-owned-test-recipient@example.com
```

Configure Tavily/Hunter/OpenAI keys. For Google Sheets only, optionally configure the Google OAuth refresh token with the Sheets scope, a spreadsheet ID and dedicated input/output tabs. SMTP does not need Gmail credentials. CRM webhook needs HTTPS, a bearer token, and a receiver implementing idempotent upserts. A booking URL (e.g. your own scheduling page) is optional; interested-reply drafts may include it but are not sent automatically.

## 3. Start privately

```sh
cd outreach
docker compose --env-file .env up -d --build
docker compose logs --tail=100 worker n8n
```

From your own computer open a local SSH tunnel (replace placeholders; use your SSH key):

```sh
ssh -N -L 8790:127.0.0.1:8790 -L 5678:127.0.0.1:5678 USER@YOUR_VPS
```

Open http://localhost:5678 (n8n), complete the owner account setup, and open http://localhost:8790 (Neyvro dashboard). Authenticate with the API token. n8n cookies are configured for HTTP through this private tunnel only. Never expose these HTTP ports publicly. If using a public proxy, use HTTPS, secure cookies, correct URL settings, access restrictions and a firewall.

Import seven workflow JSON files from compose-workflows (or use n8n's CLI to import /workflows after checking the version's CLI syntax). Assign the Header Auth credential as described in README. Do not activate schedules yet. In dashboard Setup, check readiness and click Verify mailbox connection. This tests SMTP authentication and access to the IMAP inbox without emailing anyone.

Use the dashboard to import companies, record actual eligibility, inspect and approve exact messages; review n8n stages manually. For Zoho leave sending disabled. For a different provider that explicitly permits the intended use, document permission and review date, grant structured recipient permission, quality-review and approve a draft, then complete a controlled allowlisted pilot. Never use a workaround for provider restrictions. The explicit approval, daily cap, kill switch and suppression checks remain in place. SMTP/IMAP uses standard message IDs and inbox searches; it does not guarantee provider inbox placement. Unknown sends stay quarantined. Messages that arrive in different folders, from aliases, or in nonstandard bounce forms need manual review.

## 4. Operations

- Dashboard: consult real metrics, exact outbound drafts, review reply drafts, record meetings and revenue, and open manually added LinkedIn review tasks.
- A/B: set NEYVRO_AB_TEST=true before generating new initial drafts; company-level stable assignment compares message angles. Results are descriptive, not automatic causal optimization; fewer than 30 sent contacts per variant is treated as insufficient data.
- Google Sheets: input tab and dedicated report tab; the sync imports only prospect identity, never eligibility/approval, and writes aggregate metrics using RAW cell values.
- CRM: workflow 07 posts changed contact outcomes to an authorized CRM receiver. A HubSpot-specific connector is not included; configure a receiver in your own n8n or CRM middleware to map fields and perform idempotent upserts.
- Scheduling: set an authorized HTTPS booking link; include it only in interested reply drafts and let the recipient choose a time. Meetings and revenue are recorded when confirmed, not inferred.
- LinkedIn: manual review queue only; no scraping, login automation, connection requests, or message sending through unauthorized APIs.
- Backup both named volumes. Never delete volumes to reset the system without first securing/retaining suppression data.
