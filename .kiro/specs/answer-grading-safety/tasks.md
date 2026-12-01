<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# Tasks: answer grading safety

- [x] 1. Gate + 10 withheld codes + property test over 217 doubt combinations (Claude, V3)
- [x] 2. RECOGNITION_UNCERTAIN gate (Claude, V4)
- [x] 3. Engine-agreement gate: ENGINE_DISAGREEMENT / STALE / MISSING, simulationKey, 300-circuit property (Claude, V6)
- [x] 4. UI: Check cross-checks first; verdicts and checks bound to the key; disagreement banner (Claude, V6; e2e-v6 31/31)
- [x] 5. Regression: Wheatstone bridge grade invalidation on resistor edit — 7 unit tests added to engine-check.test.ts covering simulationKey sensitivity for all 6 bridge components, stale-key guard after R2 edit, stale AGREE/DISAGREE check propagation, unconfirmed R4 withhold/confirm flow, balanced-bridge key change (Kiro, 2026-11-29; 117/117 core tests pass)
