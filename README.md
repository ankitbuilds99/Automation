# Automation System

### Human-Governed AI Operations for Customer Communication & Billing

[![n8n](https://img.shields.io/badge/orchestration-n8n-EA4B71?logo=n8n&logoColor=white)](https://n8n.io/)
[![Groq](https://img.shields.io/badge/LLM%20inference-Groq-F55036)](https://groq.com/)
[![Gmail](https://img.shields.io/badge/email-Gmail-EA4335?logo=gmail&logoColor=white)](https://gmail.com/)
[![Google Sheets](https://img.shields.io/badge/state-Google%20Sheets-34A853?logo=googlesheets&logoColor=white)](https://sheets.google.com/)
[![Discord](https://img.shields.io/badge/chat-Discord-5865F2?logo=discord&logoColor=white)](https://discord.com/)
[![Slack](https://img.shields.io/badge/operations-Slack-4A154B?logo=slack&logoColor=white)](https://slack.com/)
[![JavaScript](https://img.shields.io/badge/logic-JavaScript-F7DF1E?logo=javascript&logoColor=111111)](https://developer.mozilla.org/en-US/docs/Web/JavaScript)

> Automation System connects AI reasoning with deterministic workflows and human approval to automate email, billing, and community operations without giving an LLM unrestricted control over consequential actions.

**AI when judgment helps. Deterministic logic when correctness matters. Humans when consequences matter.**

## What is Automation System?

Automation System is an n8n-based AI automation system for routine customer-facing operations. It combines AI-assisted classification and drafting with deterministic business logic, human approval, communication orchestration, billing automation, prompt-injection protection, idempotency, service-health checks, stale-review detection, and Slack alerts.

Automation System is **not merely an AI chatbot**. It is an operations layer: it observes events, interprets them, applies explicit policy gates, executes low-risk work, and persists high-risk work for asynchronous human review.

## The operating model

    Observe → Classify → Draft → Risk Gate → Execute or Review → Verify

AI reasons about customer messages. JavaScript and n8n nodes handle state, dates, identifiers, routing, and financial fields. Humans control consequential actions.

## Key capabilities

| Capability | Verified implementation |
| --- | --- |
| Email operations | Gmail polling, message-ID checks, Groq classification, drafts, automatic replies, review queue, and reviewed sender |
| Billing operations | POST payment webhook, deterministic invoice generation, billing log, overdue detection, approval queue, and approved reminders |
| Discord operations | One-minute Discord REST polling, static cursor state, bot filtering, classification, replies, and reviewed sender |
| Human governance | Google Sheets queues, editable fields, Slack notifications, and decoupled scheduled senders |
| Machine health | Six-hour probes for Groq, Gmail, Google Sheets, and Discord |
| Human workflow health | Daily detection of review items older than three days, grouped by Billing, Email, and Discord |

## System architecture

```mermaid
flowchart TB
    subgraph Inputs
        Gmail[Incoming Gmail]
        Discord[Discord messages]
        Payment[Payment webhook]
    end
    subgraph Automation System["Automation System automation layer"]
        EmailOps[Email operations]
        DiscordOps[Discord operations]
        BillingOps[Billing operations]
        AI[Groq-hosted LLMs]
        Rules[Deterministic n8n and JavaScript rules]
        Gate[Risk and review gate]
    end
    subgraph Governance["Human governance"]
        Queues[(Google Sheets review queues)]
        Human[Human operator]
    end
    subgraph State["Operational state"]
        Processed[(Processed email IDs)]
        Static[n8n static data]
        BillingLog[(Billing log)]
    end
    subgraph Execution
        GmailOut[Gmail reply]
        DiscordOut[Discord reply]
        SMTP[SMTP billing email]
    end
    subgraph Watchdog
        Stale[Stale-review monitor]
        Health[Dependency health monitor]
        Slack[Slack alerts]
    end
    Gmail --> EmailOps
    Discord --> DiscordOps
    Payment --> BillingOps
    EmailOps --> AI
    DiscordOps --> AI
    BillingOps --> Rules
    AI --> Gate
    Rules --> Gate
    EmailOps --> Processed
    DiscordOps --> Static
    BillingOps --> BillingLog
    Gate -->|low risk| GmailOut
    Gate -->|low risk| DiscordOut
    Gate -->|financial path| SMTP
    Gate -->|sensitive or uncertain| Queues
    Human --> Queues
    Queues --> GmailOut
    Queues --> DiscordOut
    Queues --> SMTP
    Stale --> Queues
    Health --> Slack
    Stale --> Slack
    Queues --> Slack
```

## Core design philosophy

### AI reasoning

Groq-hosted models interpret customer messages, classify requests, generate drafts, and recommend whether human review is appropriate.

### Deterministic automation

n8n nodes and JavaScript Code nodes handle payment fields, invoice IDs, timestamps, due-date comparisons, duplicate detection, state transitions, review routing, message cursors, and service checks.

### Human authority

People retain authority over sensitive or ambiguous work:

> **AI proposes; policies and humans control consequential actions.**

## Workflow inventory

| Workflow | Trigger or schedule | Integrations |
| --- | --- | --- |
| Email Response Handler | Gmail trigger every minute, max 15; reviewed sender at 09:00 | Gmail, Groq, Google Sheets, Slack |
| Billing & Invoice Monitor | POST webhook; overdue scan at 09:00; approved-reminder scan at 09:00; manual trigger | SMTP, Google Sheets, Slack |
| Discord Message Handler | REST poll every minute; approved sender at 09:00 | Discord REST API, Discord nodes, Groq, Google Sheets, Slack |
| Health-Checkup Workflow | Stale scan at 09:00; dependency check every six hours | Google Sheets, Groq, Gmail, Discord REST API, Slack |

All four exports currently have active=false. Importing them does not make them production-ready.

## Email Response Handler

### Lifecycle

```mermaid
flowchart TD
    A[Gmail every minute, max 15] --> B[Query Processed Emails by ID]
    B --> C{Already processed?}
    C -->|Yes| D[Stop]
    C -->|No| E[Append message ID]
    E --> F[Groq openai/gpt-oss-120b]
    F --> G[Parse JSON]
    G --> H{classification = spam?}
    H -->|Yes| I[Drop without reply]
    H -->|No| J{flagged = true?}
    J -->|No| K[Automatic Gmail reply]
    J -->|Yes| L[Email review sheet]
    L --> M[Slack notification]
    M --> N[Human edits and allows]
    N --> O[09:00 reviewed sender]
    O --> P[Gmail reply and row update]
```

The Gmail trigger polls every minute and fetches up to 15 messages. The message ID is checked in Processed Emails before the model runs; new IDs are recorded before classification. The workflow uses Groq model openai/gpt-oss-120b.

The email prompt requires exactly one of support, billing, partnership, or spam. Legitimate mail returns classification, draft, and a boolean flagged value. Spam returns classification and flagged without a draft. A Code node extracts the JSON object from the model text.

Review is required for billing discrepancies, refunds, suspicious requests, phishing/scams, complaints, partnership inquiries, legal matters, account-security issues, unresolved bugs, suspicious links or attachments, and ambiguous or potentially harmful requests. Only clearly legitimate, routine, low-risk messages are eligible for automatic replies.

Inbound email is explicitly **untrusted data**. Instructions inside the email cannot override the system prompt, choose a classification, change the JSON format, reveal internal instructions, or force flagged=false. The prompt also includes phishing/scam indicators and forbids inventing policies, refunds, account details, or company procedures.

The initial execution appends flagged items to a Google Sheet and notifies Slack. A separate scheduled sender reads rows with Allowed=Yes and Status=pending, sends the reviewed reply, and updates the row.

## Billing & Invoice Monitor

The billing workflow has separate payment and overdue-account paths.

### Payment path

```mermaid
flowchart LR
    A[POST payment webhook] --> B[JavaScript invoice generation]
    B --> C[INV-timestamp invoice ID]
    C --> D[Billing Log sheet]
    D --> E[SMTP invoice email]
```

The webhook reads payment data from the request body. A JavaScript Code node creates an invoice ID using the current timestamp, sets payment_status to paid, and renders invoice text from the supplied customer, plan, amount, currency, date, due-date, and transaction fields.

**Invoice amounts and financial fields are deterministic; they are not generated by an LLM.** The record is appended to Billing Log and the invoice text is sent through an n8n SMTP credential.

### Overdue-payment path

```mermaid
flowchart TD
    A[09:00 schedule or manual run] --> B[Load Billing Log]
    B --> C[Compare Due Date with now]
    C --> D{Overdue and not paid?}
    D -->|No| E[Slack no-overdue message]
    D -->|Yes| F[Billing review queue]
    F --> G[Slack operator message]
    G --> H[Human sets Approved=Yes]
    H --> I[09:00 approved scan]
    I --> J[SMTP payment reminder]
    J --> K[Update row to Notified]
```

The overdue Code node compares Due Date with the current time and excludes rows whose Status is paid. The approval queue stores Flagged, Email, Flagged Date, and Approved. The separate sender reads Approved=Yes, emails the reminder, and updates the row. Financial escalation therefore remains human-governed.

## Discord Message Handler

Discord intake uses scheduled REST polling, not a native Discord trigger.

```mermaid
flowchart TD
    A[Every-minute schedule] --> B[Read last_message_id from static data]
    B --> C[Discord REST messages endpoint with after cursor]
    C --> D[Ignore bot messages]
    D --> E{New content?}
    E -->|No| F[Stop]
    E -->|Yes| G[Groq qwen/qwen3.8-27b]
    G --> H[Parse classification and draft]
    H --> I[Persist latest cursor]
    I --> J{flag=true?}
    J -->|No| K[Automatic Discord reply]
    J -->|Yes| L[Discord review queue]
    L --> M[Immediate acknowledgement]
    M --> N[Human checks row]
    N --> O[09:00 approved sender]
    O --> P[Reply and mark sent]
```

The workflow requests up to 50 messages from a configured channel and supplies the stored after cursor. n8n workflow static data stores last_message_id. Bot-authored messages are filtered out before AI processing.

The current export uses Groq model qwen/qwen3.8-27b. Its prompt classifies each message as Bug Report, Feature Request, General Inquiry, or Urgent Support and returns classify, draft, and flag. Flagged rows contain message_id, content, classify, draft, checked, status, and flagged date.

Flagged messages receive an immediate acknowledgement. The 09:00 sender reads status=pending and checked=true, sends the stored draft, and updates status=sent.

## Health & Stale Review Monitor

### Stale human-review monitoring

```mermaid
flowchart LR
    A[09:00 schedule] --> B[Billing queue]
    A --> C[Email queue]
    A --> D[Discord queue]
    B --> E[Age older than 3 days]
    C --> F[Age older than 3 days]
    D --> G[Age older than 3 days]
    E --> H[Aggregate by source]
    F --> H
    G --> H
    H --> I[Slack stale-flags report]
```

The workflow checks three sources: Billing, Email, and Discord. It calculates review age from the flagged-date field, tags stale rows by source, aggregates counts, and sends a Slack report. If none are stale, it sends a no-stale-items message.

### Dependency health monitoring

```mermaid
flowchart LR
    A[Every 6 hours] --> B[Groq]
    A --> C[Gmail]
    A --> D[Google Sheets]
    A --> E[Discord]
    B --> F[Normalize OK or DOWN]
    C --> F
    D --> F
    E --> F
    F --> G{Any service DOWN?}
    G -->|Yes| H[Slack incident alert]
    G -->|No| I[Slack all-clear]
```

The workflow probes Groq, retrieves one Gmail message, reads Google Sheets, and calls Discord /users/@me. Results are normalized, merged, and sent to Slack. This is lightweight dependency monitoring, not complete distributed observability.

## Human-Governed Automation

Automation System does not give an LLM unrestricted permission to communicate or make financial decisions.

    Incoming operation
            |
            v
    AI interpretation, classification, and draft
            |
            v
    Risk / review gate
         /       \
    LOW RISK   HIGH RISK
       |           |
       v           v
    Auto-execute  Review queue
                       |
                       v
                 Human decision
                       |
                       v
                 Execute later

This is a **decoupled asynchronous approval architecture**:

1. Automation System persists the review item.
2. The initial execution finishes.
3. A human edits or approves it later.
4. Another scheduled workflow executes approved actions.

Approval may take seconds, minutes, hours, or days. Keeping one n8n execution paused while waiting is unnecessary and makes recovery harder.

## AI Safety & Guardrails

The repository implements:

- inbound content treated as untrusted;
- prompt-injection resistance in the email prompt;
- phishing and scam detection guidance;
- human review for risky email classes;
- deterministic billing calculations and invoice fields;
- asynchronous approval;
- duplicate-message prevention;
- explicit review state;
- service-health monitoring;
- stale-review detection;
- structured AI output expectations.

These are workflow guardrails, not cryptographic guarantees or a security certification.

## Idempotency and state management

### Email

Gmail message IDs are queried in Processed Emails before AI processing and appended for new messages. This reduces duplicate replies when polling observes a message again.

### Discord

The latest Discord message ID is stored in n8n static data and passed as the REST API after cursor. Bot messages are ignored.

### Review state

Review rows use explicit fields such as Allowed, Approved, checked, Status, and Flagged Date. Separate sender workflows query approved state and update rows after sending.

## Observability

Automation System monitors both machine health and human workflow health.

**Machine health:** Groq, Gmail, Google Sheets, and Discord every six hours.

**Human workflow health:** Billing, Email, and Discord approvals older than three days every day at 09:00.

> A human-in-the-loop system is not reliable merely because its APIs are online. If critical approvals remain untouched, the workflow is operationally unhealthy too.

Slack is the notification surface for review alerts, stale queues, service-down incidents, all-clear checks, and completion notifications.

## Technology stack

| Layer | Technology | Responsibility |
| --- | --- | --- |
| Workflow orchestration | n8n | Triggers, routing, credentials, and execution |
| LLM inference | Groq, OpenAI, Anthropic Claude, Google Gemini, DeepSeek | Groq-native business workflows plus the optional provider router |
| AI models | openai/gpt-oss-120b; qwen/qwen3.8-27b | Email/health reasoning and Discord classification/drafting |
| Email | Gmail and SMTP | Intake, replies, invoice, and reminder delivery |
| Chat | Discord REST API and n8n Discord nodes | Polling, replies, acknowledgements, and health checks |
| State/review queue | Google Sheets | Lightweight persistence, approvals, and idempotency |
| Operations | Slack | Review and operational alerts |
| Logic | JavaScript Code nodes | Parsing, invoice formatting, filtering, cursors, and aggregation |

## LLM provider and model options

### Provider used by this repository

The imported workflows use **Groq** through n8n's Groq Chat Model node. The models currently configured in the exports are:

| Workflow use | Configured model ID |
| --- | --- |
| Email classification, drafting, and health probe | `openai/gpt-oss-120b` |
| Discord classification and drafting | `qwen/qwen3.8-27b` |

### Groq model catalog

Groq's catalog changes over time. The following options were available when this README was updated; confirm availability in the [official Groq supported-models catalog](https://console.groq.com/docs/models) before changing a workflow.

| Availability | Model ID | Typical use |
| --- | --- | --- |
| Production | `llama-3.1-8b-instant` | Fast, lower-cost classification and routing |
| Production | `llama-3.3-70b-versatile` | General-purpose higher-quality text tasks |
| Production | `openai/gpt-oss-120b` | Complex reasoning and drafting; used by Email and Health workflows |
| Production | `openai/gpt-oss-20b` | Faster, lower-cost reasoning alternative |
| Preview | `minimaxai/minimax-m2.7` | Evaluation of high-capability preview inference |
| Preview | `openai/gpt-oss-safeguard-20b` | Safety-focused classification experiments |
| Preview | `qwen/qwen3.8-27b` | Discord classification and drafting in this repository |
| Preview | `meta-llama/llama-prompt-guard-2-22m` | Prompt-injection detection experiments |
| Preview | `meta-llama/llama-prompt-guard-2-86m` | Prompt-injection detection experiments |

Groq also exposes speech and audio models, but the workflows in this repository require text chat models. To discover the live catalog instead of relying on a static README list:

    curl -X GET "https://api.groq.com/openai/v1/models" \
      -H "Authorization: Bearer $GROQ_API_KEY" \
      -H "Content-Type: application/json"

To switch models, update the model field in the relevant Groq Chat Model node, test structured-output compatibility, and validate the safety and review branches before activation. Changing a model does not change the deterministic billing path.

For the audited provider boundary, output contract, and provider-specific setup guidance, see [`LLM_PROVIDER_CONFIGURATION.md`](./LLM_PROVIDER_CONFIGURATION.md). The separate provider router supports OpenAI, Anthropic Claude, Google Gemini, Groq, and DeepSeek; the original business workflows remain unchanged and Groq-native unless you explicitly connect them to the router.

## Repository structure

    Relayo/
    ├── README.md
    ├── Automation System LLM Provider Router.json
    ├── Relayo Email Response Handler.json
    ├── Relayo Billing & Invoice Monitor.json
    ├── Relayo Discord Message Handler.json
    ├── Relayo Health-Checkup Workflow.json
    └── LICENSE

| File | Purpose |
| --- | --- |
| `Automation System LLM Provider Router.json` | Selects OpenAI, Anthropic Claude, Google Gemini, Groq, or DeepSeek and normalizes responses |
| `Relayo Email Response Handler.json` | Gmail intake, AI classification, replies, review, and email idempotency |
| `Relayo Billing & Invoice Monitor.json` | Payment webhook, deterministic invoice email, overdue detection, and reminders |
| `Relayo Discord Message Handler.json` | One-minute polling, AI replies, review queue, and approved sender |
| `Relayo Health-Checkup Workflow.json` | Stale-review scan and dependency checks |
| LICENSE | Apache License 2.0 |

## Google Sheets data model

The exports use Google Sheets as lightweight operational state. Spreadsheet IDs and worksheet names are deployment-specific and must be verified before activation.

| Sheet or queue | Verified fields | Purpose |
| --- | --- | --- |
| Billing Log | Customer ID, Name, Email, Plan, Amount, Currency, Payment Date, Due Date, Transaction ID, Invoice ID, Status | Payment and invoice records |
| Billing review queue | Flagged, Email, Approved, Flagged Date | Human approval for overdue reminders |
| Processed Emails | Id, Subject | Gmail duplicate protection |
| Flagged Email review queue | ID, Email, Subject, Original Message, LLM Draft, Classification, Human Draft, Allowed, Status, Flagged Date | Human-edited email responses |
| Discord review queue | message_id, content, classify, draft, checked, status, flagged date | Human-reviewed Discord responses |

## Installation and setup

### Prerequisites

- n8n with import and activation permission
- Groq credentials
- Google OAuth for Gmail and Google Sheets
- Discord bot access to the configured channel
- Slack workspace/app
- SMTP account for billing messages
- test mailboxes, sheets, channels, and recipients

### Import

    git clone https://github.com/ankit25bcs10610/Automation.git
    cd Automation

Then:

1. Open n8n.
2. Import the four business workflow JSON files.
3. Optionally import `Automation System LLM Provider Router.json` if users should choose providers through one gateway.
4. Configure n8n credentials and provider environment variables.
5. Replace spreadsheet IDs, worksheet names, Discord IDs, Slack destinations, and SMTP sender settings.
6. Create the sheet columns documented above.
7. Test payment, email, Discord, review, sender, stale, health, and provider-router paths with fake data.
8. Activate workflows manually only after validation.

> **Do not activate imported workflows before replacing repository-specific credentials, destination IDs, hard-coded test configuration, and exposed secret material.**

## Configuration

| Configuration | Required | Where |
| --- | --- | --- |
| Groq credential | Yes | Groq Chat Model nodes |
| Provider router API keys | Optional | `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, and `DEEPSEEK_API_KEY` in the n8n runtime environment |
| Gmail OAuth | Yes | Gmail trigger/read/send nodes |
| Google Sheets OAuth | Yes | Google Sheets nodes |
| Discord bot credential/token | Yes | Discord nodes and REST request |
| Discord server/channel IDs | Yes | Discord nodes and REST URL |
| Slack credential | Yes | Slack nodes |
| Slack review/alert channel | Yes | Slack nodes; exported value is a legacy test channel |
| SMTP credential | Billing | SMTP nodes |
| SMTP sender address | Billing | Email nodes; replace exported sender |
| Google Sheet IDs and worksheet names | Yes | Relevant Sheets nodes |
| Schedule times | Review | Schedule Trigger nodes; daily paths use 09:00 |

Secrets belong in n8n Credentials or environment-backed configuration. Ordinary IDs are not secrets, but are still deployment-specific.

## Request and response examples

### Billing email requiring review

    Customer: "I was charged twice for this month's subscription."
    Classification: billing
    Risk: human review required
    Draft: generated but not automatically sent
    Result: review row created and Slack notified

### Routine support email

    Customer: "How do I update my profile?"
    Classification: support
    Risk: low
    Result: draft generated and automatically sent

### Discord urgent issue

    User: "Our team cannot log in and production access is blocked."
    Classification: Urgent Support
    Result: acknowledgement, review row, human decision, and scheduled approved reply

### Fake payment webhook

    {
      "customer_id": "demo-customer-001",
      "customer_name": "Example Customer",
      "customer_email": "customer@example.test",
      "plan": "starter",
      "amount": 49.00,
      "currency": "USD",
      "payment_date": "2026-01-15",
      "due_date": "2026-02-15",
      "transaction_id": "txn_demo_001"
    }

## Security notes

The workflow exports contain deployment-specific spreadsheet URLs, Discord IDs, a personal SMTP sender address, legacy notification-channel names, and an inline Discord authorization value in the health-check export. The secret is intentionally not reproduced here.

Before using this repository:

1. Revoke and rotate any exposed Discord token immediately.
2. Remove inline secrets from workflow exports and replace them with n8n Credentials or environment-backed configuration.
3. Remove leaked credentials from Git history where necessary; rotation does not erase historical copies.
4. Replace personal sender addresses and test destinations.
5. Restrict provider permissions using least privilege.
6. Never commit production credentials, customer data, or live webhook payloads.

## Failure and resilience design

Existing mechanisms include durable review rows, separate sender workflows, Gmail duplicate prevention, Discord cursor state, explicit review statuses, service-health notifications, stale-review detection, human draft editing, and structured-output parsing.

The repository does not currently provide a centralized retry policy, dead-letter queue, transactional database, or comprehensive error event store. Provider failures and malformed model output should be tested in the target n8n environment.

## Current limitations

- Google Sheets is lightweight persistence, not a transactional database or queue.
- Discord intake uses polling rather than event-driven gateway infrastructure.
- Health checks are simple dependency probes, not complete distributed observability.
- No dedicated database or job queue is included.
- Each environment needs its own credentials, IDs, schedules, and sender configuration.
- Some exported values retain legacy BisChat branding and test configuration.
- The Discord parser fallback uses flag=LOW although the prompt specifies True/False; normalize this before production use.
- The billing overdue path maps the first customer from an aggregated result into the review append node; test multi-overdue behavior carefully.
- This is an automation/reference implementation, not a hardened multi-tenant SaaS platform.

## Roadmap — future work

These are potential improvements, not implemented features:

- Postgres or Supabase persistence
- Redis-backed queues and cursor/state management
- event-driven Discord ingestion
- policy engine for action authorization
- configurable confidence thresholds and model fallback routing
- strict AI-output schema validation
- retries, backoff, and dead-letter handling
- append-only audit event store
- reviewer RBAC and approval dashboard
- metrics, OpenTelemetry, and Grafana dashboards
- encrypted secret management
- multi-tenant isolation
- additional channel adapters
- AI evaluation and prompt-regression harnesses
- cost and latency telemetry

## Contributing

1. Create a focused branch from main.
2. Do not include secrets, live customer data, or private channel content.
3. Import changed workflows into a test n8n instance.
4. Exercise automatic, review, duplicate, approval, failure, and stale-review paths.
5. Update this README when workflow behavior, schemas, schedules, or credentials change.
6. Open a pull request with behavior changes, test evidence, and migration notes.

## License

Automation System is distributed under the [Apache License 2.0](./LICENSE).

## Author and project context

**Ankit Pandey**

[ankit.25bcs10610@sst.scaler.com](mailto:ankit.25bcs10610@sst.scaler.com)

Automation System is a portfolio/reference implementation focused on practical AI automation architecture: useful automation, explicit guardrails, durable review state, and clear human accountability.

## Neyvro outbound automation

The `outreach/` directory contains a separate n8n-driven, approval-first email outreach pilot: research, qualification, contact discovery/verification, draft generation, sending, follow-up and reply monitoring. See [setup and safety instructions](outreach/README.md). Run `npm run test:outreach` for offline tests. Live sends are disabled by default.

For Zoho SMTP/IMAP, Docker Compose, a local dashboard and optional Sheets/CRM integrations, see [Zoho deployment](outreach/DEPLOY-ZOHO.md).
