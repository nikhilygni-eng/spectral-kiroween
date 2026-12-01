---
inclusion: always
---

# Benchmark rules (Spectral)

- Labels are `benchmark/ground_truth/` and `annotations/`. Never read either from any code that calls a vision model. Only `scoring/`, `report/` and `selfcheck/` may load labels.
- Never write, move or delete anything inside `benchmark/`. It is the frozen kit, including the committed 42/42 evidence in `benchmark/runs/`. `selfcheck` runs the validator on a temporary copy. All harness outputs go to the repo-root `runs/`.
- Never change thresholds, answer keys, netlists, answer boxes or photos. If something looks wrong, stop and ask.
- Tune prompts on the `dev` split only. A `test` run is final for its frozen config. Don't touch the test split until the config is frozen.
- Model sampling: use each provider's documented, supported settings (Gemini 3: default temperature 1.0). If an API rejects a setting, stop and report; never drop it silently. Record model ID, reported model version, API version, sampling and thinking settings for every call.
- No paid API calls unless the developer has approved them for that session. Use the fake provider in tests.
- Python 3.12 or newer (developed on 3.14), type hints, `pytest` + `hypothesis`. ngspice via subprocess in batch mode (`ngspice -b`).
- SPICE values: `Meg` for megaohm (`M` means milli). Accept `u` and `µ` for micro when parsing handwriting.
- Currents: I(Rx) is positive from the element's first node to its second node, as in the answer key and the drawn arrows.
- Verdicts follow `benchmark/kiro/grading_edge_cases.md` plus requirement 5.6 of the spec. When in doubt: Needs confirmation.
- After each completed task, append one line to `KIRO_LOG.md`: date, Kiro feature used, what happened, commit hash.
