# LLM Provider Configuration

## Current implementation

The exported n8n workflows currently use Groq-native LangChain nodes:

| Workflow | Current provider | Current model |
| --- | --- | --- |
| Email Response Handler | Groq | `openai/gpt-oss-120b` |
| Discord Message Handler | Groq | `qwen/qwen3.8-27b` |
| Health-Checkup Workflow | Groq | `openai/gpt-oss-120b` |
| Billing & Invoice Monitor | None | Billing is deterministic and does not use an LLM |

There are no OpenAI, Anthropic, Gemini, or DeepSeek nodes in the current exports.

## Provider adapter contract

Any replacement provider must preserve the contract expected by the downstream Code and If nodes:

### Email and health workflows

The model output must be text containing valid JSON. Email classification expects:

```json
{"classification":"support","draft":"reply text","flagged":false}
```

For spam, the prompt requests no draft:

```json
{"classification":"spam","flagged":true}
```

The health probe only needs a successful response to `reply with "OK"`.

### Discord workflow

The model output must be text containing valid JSON:

```json
{
  "classify": "Bug Report",
  "draft": "A concise reply",
  "flag": "True"
}
```

The existing Discord parser has a defensive fallback of `LOW` for `flag` when parsing fails. Normalize this to `True` or `False` before using another provider.

## Supported provider options for a future adapter

| Provider | n8n integration approach | Credential required | API compatibility note |
| --- | --- | --- | --- |
| Groq | Existing Groq Chat Model node | Groq API credential | Current implementation; model IDs are Groq catalog IDs |
| OpenAI | OpenAI Chat Model node or OpenAI-compatible HTTP Request | OpenAI API key | Preserve the text/JSON output contract |
| Anthropic Claude | Anthropic Chat Model node or HTTP Request | Anthropic API key | Map the response content block to plain text before parsing |
| Google Gemini | Google Gemini Chat Model node or HTTP Request | Gemini API key/OAuth | Map the candidate text to the same plain-text contract |
| DeepSeek | OpenAI-compatible HTTP Request or compatible chat node | DeepSeek API key | Use the DeepSeek base URL and map the message content |

## Safe provider-switch procedure

1. Duplicate the relevant workflow before changing its model node.
2. Create the provider credential in n8n; never place a key in an exported JSON file.
3. Replace only the AI model node, keeping the prompt, parser, risk gate, and review path unchanged.
4. Confirm that the provider returns plain text containing the required JSON.
5. Test valid output, fenced JSON, malformed output, prompt injection, spam, billing disputes, and ambiguous requests.
6. Confirm that low-risk replies, review rows, Slack alerts, and duplicate protection still behave identically.
7. Activate the replacement only after the original Groq workflow passes regression tests.

## Important boundary

This repository does not yet include a runtime provider selector or automatic failover router. Adding one safely requires duplicating or routing the LangChain model branch in each n8n workflow and normalizing provider-specific response formats. The existing workflows remain Groq-backed until that adapter is wired and tested.
