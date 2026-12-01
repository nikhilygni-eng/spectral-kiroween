# Kiro prompt: benchmark-harness spec (v1.2, 2026-11-16)

Paste into Kiro chat in Spec mode, with `.kiro/specs/benchmark-harness/requirements.md` open.

```text
Use the spec at .kiro/specs/benchmark-harness/requirements.md (v1.2) and the steering files in .kiro/steering/ (benchmark-rules.md, tech.md, product.md).

Goal: design a Python CLI in tools/benchmark/ that measures whether vision models can read phone photos of hand-drawn circuits and handwritten answers correctly and safely. It is the go/no-go evidence for our Kiroween project, Spectral.

Inputs already in the repo (read-only):
- benchmark/manifest.json (30 photos, splits, thresholds, answer-location metric)
- benchmark/ground_truth/answer_key.json and netlists/*.cir (labels; must never reach a model)
- annotations/answer_boxes.json (labels; does not exist yet, see requirement 5.5)
- benchmark/tools/validate_ngspice.py (passes 42/42 on native ngspice-45.2)
- benchmark/kiro/recognition_prompt_v2.md, recognition_schema.json (frozen prompt and output schema)
- benchmark/kiro/grading_edge_cases.md (verdict rules, clarified by requirement 5.6)

This session produces design.md and tasks.md ONLY. Do not create or edit any code, tests, config or other files, and do not run commands.

1. Review requirements.md and ask me about anything still ambiguous before designing. Do not add requirements. The decision log at the end of requirements.md records decisions already made; don't reopen them.
2. Write design.md: four phases (predict, simulate and grade, score, report) with verdicts written to disk before any label is read; a module layout that enforces input isolation (model clients cannot import the label loaders) plus the tests that prove it; selfcheck on a temporary copy of benchmark/; the typed-graph matcher (networkx isomorphism, element type and source polarity as attributes, ground pinned); the exact edit-count search with its time limit; the verdict rules including requirement 5.6; the box-containment check; Wilson intervals; the ngspice batch-mode wrapper; provider configs recording model IDs, API versions, sampling and thinking settings; a fake provider for tests; the test ledger and dev consistency runs.
3. Write tasks.md in this order: (0) package skeleton and isolation test, (1) selfcheck wrapper, (2) prefix and unit parser with property-based tests, (3) circuit model, truth loader and schema converter, (4) graph matcher and edit count with property-based tests, (5) netlist writer and ngspice wrapper with a conformance test against the 42 reference values, (6) grader rules with property and edge-case tests, (7) model clients for gemini-3.6-flash and claude-sonnet-4-6 plus a fake provider (no paid calls in tests), (8) frozen config and test ledger, (9) scoring, (10) end-to-end dry run on predictions built from truth inside tests, (11) report, (12) phone check page and Pages Function attempt in tools/phone-check/. Map every task to requirement numbers.
4. Never write inside benchmark/. Never change thresholds, answer keys, netlists or photos. If something looks wrong, stop and tell me.
```
