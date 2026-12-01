---
inclusion: always
---

# Spectral: technical conventions

## Layout

- `packages/circuit-core` — circuit model, parser, netlist writer, sanity checks, engine adapters (TypeScript)
- `packages/safe-grader` — verdict logic, pure functions (TypeScript)
- `apps/web` — React + TypeScript + Vite app (after the Nov 24 decision)
- `functions/api` — Cloudflare Pages Function for recognition (after the decision)
- `tools/benchmark` — Python harness (pytest + Hypothesis), Python 3.12+; venv at repo-root `.venv/` (git-ignored)
- `tools/phone-check` — static eecircuit-engine page + Pages Function attempt (benchmark requirement 7)
- `benchmark/` — frozen kit v1.1.1; read-only, never written
- `annotations/` — hand-made labels such as `answer_boxes.json`; treated like ground truth
- `runs/` — all harness outputs (selfcheck reports, benchmark runs, test ledger)

## Rules

- TypeScript strict mode. No `any` in `circuit-core` or `safe-grader`.
- Validate every external input with Zod (model replies, uploaded JSON).
- SI units internally. Format only at the UI edge.
- SPICE: write megaohm as `Meg`; `M` means milli. Ground is node `0`.
- Currents: I(Rx) positive from `terminals[0]` to `terminals[1]`; source current = delivered out of the + terminal.
- Tests: Vitest + fast-check for TypeScript; pytest + Hypothesis for Python. Every requirement maps to at least one test.
- Never weaken a test or a tolerance to make it pass. If a test seems wrong, stop and ask.
- No new dependency without a one-line reason in the commit message.
- Never read `benchmark/ground_truth/` from code that calls a vision model.
- Append a line to `KIRO_LOG.md` after each completed task.
