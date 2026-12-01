<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# Design: answer grading safety

`core/src/grade.ts`; doubt sources are explicit inputs; transient references are re-solved at half step (|Δ| ≤ ¼ of the correct band). Bands come from the course/kit (defaults are placeholders: 2 % / 10 %, abs floor 1e-6).
