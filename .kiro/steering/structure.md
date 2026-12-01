---
inclusion: always
---
<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# Structure

```
core/                 pure engine + tests (102)
sim/                  native ngspice backend + comparison (18)
recognition/          src (adapter/schema/providers) · server · bench · test (114)
bench-integration/    frozen kit verification/evaluation (7)
prototype/            UI src · build.mjs · e2e-v2/v3/v4 · audit-a11y.mjs
tools/spectral-bench-mcp/   MCP server (3)
.kiro/                steering · specs · hooks · settings (drafts until Kiro runs them)
docs/                 architecture, recognition, benchmark, deployment, reviews
deploy/               Dockerfile, compose, Caddy example
.github/workflows/    CI
test-results*/        raw evidence per version (never edited after the fact)
KIRO_LOG.md           what Kiro actually did, dated, with exact test counts
```
Rules: nothing under a frozen kit directory is written to; `core/` imports nothing from `prototype/`, `recognition/server` or `sim/`.
