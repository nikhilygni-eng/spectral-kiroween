---
inclusion: fileMatch
fileMatchPattern: "core/**/*.ts"
---
<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# Simulation correctness (also applies to sim/ and bench-integration/)

- SPICE sign convention: `i(Vx)` positive into the + node through the source; delivering sources read negative.
- PULSE with tr/tf = 0 → TSTEP (ngspice behaviour; the preview mirrors it).
- Transient starts from the DC operating point unless UIC.
- Every path returns a typed error; never NaN, never a throw into the UI.
- ngspice exits 0 on failed analyses: classify from the log; a failed analysis outranks the "no such vector" symptom.
- Preview vs ngspice: op ≤ 1e-6 relative (print precision ≈ 1e-7), transient ≤ 1 % of signal scale. A larger gap on a linear circuit is a bug.
- Before finishing any change here, run `npm run test:core && npm run test:sim`.
