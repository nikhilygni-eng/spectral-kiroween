---
inclusion: always
---
<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# Security

- Never commit `.env`, keys, tokens or credentials; `.env.example` lists names only.
- API keys live only in the server process environment. No key in MCP configs, hooks, logs, tests (fake literals only) or client code.
- Paid endpoints: passcode session + per-client rate limit + concurrency cap + daily cost cap. Bind to 127.0.0.1 unless deliberately deployed behind TLS with a passcode.
- Netlists from any source: `.control` blocks stripped, names restricted to `[A-Za-z0-9_]`.
- Do not deploy publicly, buy services or raise caps without the owner's explicit approval.
