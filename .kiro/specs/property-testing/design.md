<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# Design: property-based testing

| Property | Generator | Runs | Location |
|---|---|---|---|
| KCL / Tellegen / passivity / linearity / max principle / relabel | randomResistorNetwork | 200–500 | core/test/property.test.ts |
| Netlist order independence, unit round-trip | random networks / log-uniform values | 300 / 5000 | core/test/netlist,units |
| Matcher scramble / value / split / rewiring / false positives | random networks + scramble | 300–400 | core/test/match*.test.ts |
| Grading never verdicts under doubt | all flag subsets × 7 answers | 217 | core/test/grade.test.ts |
| Preview ≡ ngspice | random networks | 150 | sim/test/native.test.ts |
| Engine gate never verdicts on disagree/fail | random dividers × 3 answers | 300 | core/test/engine-check.test.ts |
| No hostile input reaches netlist text | random junk in ids/nodes/values/waves/title | 2000 | recognition/test/hardening.test.ts |
Planned: fast-check for shrinking (needs network); metamorphic recognition tests on real photos (rotation/scale/JPEG) once photos exist.
