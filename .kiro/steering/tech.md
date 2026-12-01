---
inclusion: always
---
<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# Tech

- TypeScript strict everywhere; tests use `node:test` via `tsx`; property tests use a seeded PRNG and print the seed.
- `core/`: pure TS (no DOM, no Node APIs): model, validate, netlist, preview MNA solver, matcher, grader.
- `sim/`: Node-only native ngspice runner (child_process) + engine comparison.
- `recognition/`: adapter + schema (browser-safe), `server/` (Node: vision provider, sharp preprocessing, auth, limits), `bench/` (30-photo harness).
- `bench-integration/`: frozen 15-netlist kit verification/evaluation (read-only).
- `prototype/`: React 19 UI built into one HTML file with `bun build.mjs`; Playwright e2e and a scripted a11y audit.
- `tools/spectral-bench-mcp/`: dependency-free MCP server over the frozen kit (read-only).
- SPICE units: `M` = milli, `MEG` = mega. SPICE is case-insensitive: refuse names that differ only by case.
- Secrets only from server env (`.env`, never committed). The browser never sees API keys.
