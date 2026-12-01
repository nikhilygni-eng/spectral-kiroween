# Kiro Task 0, exactly as Kiro wrote it

Exported unchanged from commit `909ee19` ("Implement Kiro Task 0 benchmark skeleton and import isolation tests",
2026-11-16 16:36 IST) of the owner's original local harness repo, with `git archive`. Kiro IDE 1.4.178 wrote these
files in spec mode, in session `sess_25ace0d7…` (see `../kiro-session-summary.json`). Claude later extended the same
package for Tasks 1–3; that mixed-authorship version stays in the private repository because its tests contain
frozen-benchmark material.

The 6 tests in `tools/benchmark/tests/test_isolation.py` prove, by walking the import graph, that model-calling code
cannot import the answer key.
