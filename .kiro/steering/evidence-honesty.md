---
inclusion: always
---
<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# Evidence and honesty

- Quote test results only from commands run in the current session, with exact pass/fail/skip counts.
- KIRO_LOG.md records authorship precisely: "Kiro generated", "user edited", or "imported from Claude draft". Never relabel imported work as Kiro's.
- Recognition accuracy is quoted only from `bench/results/*/report.md` of a non-PARTIAL run on the frozen 30-photo kit. Mock or synthetic runs are plumbing tests, never results.
- Never edit frozen answer keys, thresholds, reference netlists or photos; a disagreement is a reported discrepancy.
- "Live recognition" is untested until a run with a real key is logged with model, latency, tokens and cost.
