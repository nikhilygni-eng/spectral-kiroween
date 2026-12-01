<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# Design: recognition pipeline

Browser `httpProvider` → server `/api/recognize` (auth, rate, daily cap, concurrency) → `prepareImage` (sharp) → `callClaude` (strict tool `report_circuit`, `tool_choice: auto`) → `wireToSchema` → `validateRecognition` → optional `combineReads` → JSON with `meta` (quality warnings, doubts, model, reads) → browser `recognizeCircuit` validates again → `toCandidate` (flags, alternatives, ambiguous junctions, unsupported parts, doubts, boxes).
See docs/RECOGNITION_INTEGRATION.md.
