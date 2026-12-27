# Hardening release: AI, security, operations, scale and revenue

## Migration and deployment
Back up the SQLite database and n8n volume before upgrading. New tables and indexes are additive and created at startup; there is no destructive schema migration. Backups still contain prospect personal data. Protect data and secrets. Run one worker instance; lease records protect retry-safe entity stages, but the service is not a horizontally scalable distributed mail sender. Compose now requires an explicit tested n8n image tag and uses a read-only worker filesystem plus healthcheck. Docker itself has not been tested in this development environment.

### Important sending gate
Regular Zoho Mail's published [usage policy](https://www.zoho.com/mail/help/usage-policy.html) prohibits automated and marketing email. The worker refuses sending via known Zoho SMTP/IMAP hostnames even when a provider review has been entered. This is not a provider allowlist: for another provider, confirm it actually permits the specific intended communication using the official policy, not merely that it offers SMTP. Set NEYVRO_PROVIDER_APPROVED=true only when confirmed, alongside NEYVRO_PROVIDER_POLICY_URL and NEYVRO_PROVIDER_POLICY_REVIEWED_AT (expires after 90 days). Sending starts disabled and pilot recipients are allowlisted. No real email has been sent in these tests.

### Permissions and reviews
Legacy free-text eligibility records remain for audit but do not authorize automated sending. Enter a real basis, evidence/source and review expiration (within one year) in dashboard Contacts, or CLI:
```
npm run outreach -- eligible CONTACT_ID consent YYYY-MM-DD "Document actual recipient permission and its source/date"
```
Use the appropriate actual basis; these records are not legal determinations. Suppression cannot be bypassed by recording new permission. Exact AI grounding review (score >=70 and grounded true) and human approval are required before sending. Low-confidence drafts remain for review; old drafts may be reviewed in the dashboard, which resets previous approval. A source quote being present does not prove the source is authoritative; a reviewer must check attribution, recency, and claims. Research refresh defaults to 14 days.

## Six areas
- AI: strict signal excerpt validation against retrieved text, a source-diversity score ceiling, evidence history and periodic refresh, second-pass review and concise recent reply history for objection drafts. Does not independently validate every claim or assert purchase intent.
- Security: separate optional worker/operator/viewer tokens, admin token, minimum length and distinctness checks; admin-only permission grant and queue reset, role-level audit log; viewer sees aggregate metrics and readiness only. Worker token only runs configured stages. Use strong random credentials and HTTPS/private tunnel. Roles are shared tokens, not individual SSO or tamper-proof audit. Revoke/rotate legacy exposed credential. Store .env securely.
- Dashboard: filtered/paginated contacts, draft quality, retry/dead queue, audit, signal and score cohorts, daily activity, provider calls/failures and aggregate response lag. No invented data. Provider latency and calls are actual local measurements; costs and usage tokens are not measured by this wrapper.
- Scale: SQLite indexes, durable retry records with leases, exponential retry delays and dead jobs after five attempts for research, discovery, draft, follow-up preparation and reply checks. Dead jobs require admin review. Fair bounded reply polling prioritizes least recently checked contacts; follow-up still checks inbound immediately. This is not true incremental IMAP UID sync. Unknown mail sends remain quarantined, never auto-retried. Do not raise sending limits to compensate for queue backlog.
- Production readiness: health endpoint and Compose health check, required pinned n8n image, private port binding, scoped tokens and fail-closed policy/permission/quality gates. Runtime tests only; deployment on real infrastructure and provider credentials still needed.
- Revenue: first-send score/signal/variant snapshot for new sends; historical rows without snapshot use available metrics and signal unclassified. Outcome change history, contact-level positive reply/meeting percentages and revenue per sent contact, signal and score cohort analysis. Actual revenue is manually recorded in USD cents. No causal attribution, automated optimization, or guarantee of conversion lift.

## Admin operations
Use the Retry queue page to inspect failures and explicitly reset dead retry-safe jobs after resolving the underlying problem. Uncertain send recovery remains manual via CLI; never automatically retry SMTP sends because the provider may have accepted them. The worker audit log records action name/role/result, not credentials or message bodies. Provider logs record operation counts, timings and success status. Review operational metrics, backups and single-worker service health in production.

Run `npm run test:outreach` for offline tests and verify your chosen n8n release imports the workflows.
