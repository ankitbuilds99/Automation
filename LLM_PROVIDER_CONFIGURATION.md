# LLM Provider Configuration

## Current implementation

The exported n8n workflows currently use Groq-native LangChain nodes:

| Workflow | Current provider | Current model |
| --- | --- | --- |
| Email Response Handler | Groq | `openai/gpt-oss-120b` |
| Discord Message Handler | Groq | `qwen/qwen3.8-27b` |
| Health-Checkup Workflow | Groq | `openai/gpt-oss-120b` |
| Billing & Invoice Monitor | None | Billing is deterministic and does not use an LLM |

The business workflows remain Groq-native, and the separate `Automation System LLM Provider Router.json` workflow provides HTTP branches for OpenAI, Anthropic Claude, Google Gemini, Groq, and DeepSeek.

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

## Supported provider options

| Provider | n8n integration approach | Credential required | API compatibility note |
| --- | --- | --- | --- |
| Groq | Existing Groq Chat Model node | Groq API credential | Current implementation; model IDs are Groq catalog IDs |
| OpenAI | Provider Router HTTP branch | `OPENAI_API_KEY` | OpenAI chat-completions response is normalized to plain text |
| Anthropic Claude | Provider Router HTTP branch | `ANTHROPIC_API_KEY` | Anthropic content block is normalized to plain text |
| Google Gemini | Provider Router HTTP branch | `GEMINI_API_KEY` | Gemini candidate text is normalized to plain text |
| DeepSeek | Provider Router HTTP branch | `DEEPSEEK_API_KEY` | OpenAI-compatible chat response is normalized to plain text |

## Safe provider-switch procedure

1. Import `Automation System LLM Provider Router.json`.
2. Set the provider API key as an n8n runtime environment variable; never place a key in an exported JSON file.
3. Call the router webhook with provider, model, system_prompt, and user_prompt.
4. Confirm that the router returns plain text containing the required JSON.
5. Test valid output, fenced JSON, malformed output, prompt injection, spam, billing disputes, and ambiguous requests.
6. Connect the business workflow to the router only after its review and duplicate-protection paths pass regression tests.

## Important boundary

The repository now includes Automation System LLM Provider Router.json. Import it as a separate n8n workflow, then call its webhook with provider, model, system_prompt, and user_prompt. It returns a normalized text field for the existing JSON parsers.

Example request:

    {
      "provider": "deepseek",
      "model": "deepseek-chat",
      "system_prompt": "Return only valid JSON.",
      "user_prompt": "Classify this customer message: ..."
    }

Set API keys as n8n environment variables: OPENAI_API_KEY, ANTHROPIC_API_KEY, GEMINI_API_KEY, GROQ_API_KEY, and DEEPSEEK_API_KEY. The original workflow exports remain Groq-native until their LangChain model branches are migrated to call this router; do not activate both paths for the same production traffic without testing.
