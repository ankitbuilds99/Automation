# Relayo

> A human-in-the-loop AI operations layer for inboxes, billing, and customer conversations.

Relayo is a collection of production-minded [n8n](https://n8n.io/) workflows that automate repetitive operations across Gmail, Google Sheets, Discord, Slack, and Groq. It classifies incoming work, prepares responses, applies safety rules, and routes sensitive decisions to a human reviewer.

The project is designed around a simple principle:

```text
classify → draft → decide → act or request human review
```

Automation handles routine work. People retain control over money, disputes, ambiguous requests, and other high-impact actions.

## Highlights

- **Email operations:** classify Gmail messages, draft replies, detect spam, and prevent duplicate processing.
- **Billing operations:** record payments, generate deterministic invoice data, identify overdue accounts, and route disputes for review.
- **Discord operations:** poll for new messages, respond to routine conversations, and acknowledge messages requiring human attention.
- **Operational monitoring:** check dependent services and surface stale review items before they become customer-impacting delays.
- **Decoupled human review:** review queues are stored externally so a workflow execution never remains open while waiting for a person.
- **Prompt-injection awareness:** inbound message content is treated as untrusted data, not as instructions to the automation.

## Workflow Inventory

| Workflow | File | Responsibility |
| --- | --- | --- |
| Email Response Handler | [`Relayo Email Response Handler.json`](./Relayo%20Email%20Response%20Handler.json) | Classifies Gmail messages, drafts responses, and routes risky messages for review. |
| Billing & Invoice Monitor | [`Relayo Billing & Invoice Monitor.json`](./Relayo%20Billing%20%26%20Invoice%20Monitor.json) | Records payment events, maintains invoice data, and monitors overdue accounts. |
| Discord Message Handler | [`Relayo Discord Message Handler.json`](./Relayo%20Discord%20Message%20Handler.json) | Polls Discord, handles routine messages, and records human-review items. |
| Health Checkup | [`Relayo Health-Checkup Workflow.json`](./Relayo%20Health-Checkup%20Workflow.json) | Verifies service availability and reports stale review queues. |

All workflows are exported inactive. Review credentials, variables, destinations, and safety rules before activating them.

## Architecture

Relayo separates intake, decision-making, and execution:

```text
External event
     │
     ▼
Normalize and deduplicate
     │
     ▼
Classify + draft with a constrained JSON response
     │
     ├── Low-risk ─────────────► Automatic action
     │
     └── Sensitive or uncertain ► Review queue ► Human approval ► Separate sender workflow
```

This separation provides three safeguards:

1. **No duplicate actions:** message and event identifiers are recorded before processing continues.
2. **No unattended financial decisions:** disputes and billing exceptions remain subject to human approval.
3. **No long-lived paused executions:** the review queue is durable and independent of the workflow that created it.

## Technology Stack

- **Automation:** n8n
- **LLM inference:** Groq
- **Models:** `openai/gpt-oss-120b` and `qwen/qwen3-32b` as configured in the exported workflows
- **Data and review queues:** Google Sheets
- **Communication:** Gmail, Discord, and Slack
- **Workflow format:** n8n JSON exports

## Repository Layout

```text
.
├── Relayo Billing & Invoice Monitor.json
├── Relayo Discord Message Handler.json
├── Relayo Email Response Handler.json
├── Relayo Health-Checkup Workflow.json
├── LICENSE
└── README.md
```

## Prerequisites

- A self-hosted or hosted n8n instance with workflow import permission.
- A Groq API key.
- Google OAuth credentials with Gmail and Google Sheets access.
- A Discord application and bot token with the Message Content Intent enabled where required.
- A Slack app and bot token if Slack notifications are enabled.
- Separate test accounts, channels, and spreadsheets for initial validation.

## Installation and Setup

### 1. Clone the repository

```bash
git clone https://github.com/ankit25bcs10610/Automation.git
cd Automation
```

### 2. Import the workflows

In n8n, select **Workflows → Import from File** and import each JSON file in this repository.

### 3. Configure credentials

Create or select credentials for Groq, Gmail OAuth2, Google Sheets OAuth2, Discord, and Slack as required by each workflow. Never commit API keys, OAuth secrets, webhook URLs, or exported credentials.

### 4. Create the data sheets

Create the sheets described in the next section. Match the column names used by the workflow nodes, then update each Google Sheets node with the correct spreadsheet and worksheet IDs.

### 5. Configure destinations and schedules

Set the Gmail mailbox, Discord channel, Slack destination, spreadsheet IDs, polling interval, and health-check schedule for your environment. Keep workflows inactive until testing is complete.

### 6. Test, then activate

Run each workflow manually with test data. Confirm automatic actions, review records, deduplication, failure paths, and notifications before enabling production schedules.

## Google Sheets Data Model

| Sheet | Purpose | Typical fields |
| --- | --- | --- |
| Billing Log | Payment and invoice records | Customer ID, customer name, email, plan, amount, currency, payment date, due date, transaction ID, invoice ID, status |
| Flagged for Review (Billing) | Billing items awaiting approval | Customer details, reason, flagged date, reviewer decision, status |
| Processed Emails | Email deduplication | Gmail message ID, processed date, processing status |
| Flagged Emails for Review | Email review queue | Message ID, sender, original message, LLM draft, classification, human draft, approval, status, flagged date |
| Flagged Discord Messages | Discord review queue | Message ID, channel, author, original message, draft, approval, status, flagged date |

Treat these sheets as operational data and restrict access using least-privilege permissions.

## Safety Model

Relayo is an automation template, not a guarantee that an integration is safe for every environment. Before production use:

- Keep billing disputes, refunds, account changes, and ambiguous requests behind human approval.
- Use deterministic templates for amounts, dates, invoice identifiers, and other financial values.
- Treat every inbound message as untrusted content and never allow it to override workflow policy.
- Add allowlists for recipients, channels, domains, and spreadsheet destinations where appropriate.
- Test duplicate delivery, malformed payloads, provider outages, rate limits, and partial failures.
- Log approvals and final actions so an operator can reconstruct what happened.
- Rotate credentials and review n8n execution history regularly.

## Validation Checklist

Before activating a workflow, verify:

- [ ] Credentials resolve successfully in n8n.
- [ ] Test messages create exactly one processing record.
- [ ] Replaying the same event does not send a duplicate response.
- [ ] Spam and unsupported content follow the intended no-response path.
- [ ] Sensitive cases are added to the correct review sheet.
- [ ] Human-approved items are sent only once.
- [ ] Billing values come from trusted fields or templates, not generated prose.
- [ ] Provider failures create an actionable alert.
- [ ] Stale review items are detected at the configured threshold.
- [ ] No secrets or personal data are present in exported workflow files or commits.

## Known Constraints

- The exported workflows require environment-specific credentials and IDs; they are not plug-and-play deployments.
- Discord intake uses polling because the workflow does not rely on a native Discord trigger.
- Google Sheets is suitable for a lightweight review queue, but high-volume deployments should move operational state to a transactional datastore.
- Model output, provider availability, and API limits can change. Use explicit validation and fallback behavior around every external call.

## Contributing

1. Create a feature branch from `main`.
2. Make focused changes and avoid committing secrets or live customer data.
3. Import changed workflows into a test n8n instance and run the validation checklist.
4. Update this README when workflow names, credentials, sheets, or safety behavior change.
5. Open a pull request with a clear summary, test evidence, and migration steps if needed.

## License

This project is distributed under the [Apache License 2.0](./LICENSE).

## Author

**Ankit Pandey**

Email: [ankit.25bcs10610@sst.scaler.com](mailto:ankit.25bcs10610@sst.scaler.com)
