---
inclusion: fileMatch
fileMatchPattern: "recognition/**/*.ts"
---
<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# Recognition

- Model output is validated (`validateRecognition`) and never repaired; inconsistent readings are 502 SCHEMA_INVALID.
- Low confidence → flagged reading with one-tap alternatives; uncertain crossings → ambiguous junctions; unsupported kinds → listed, excluded, grading withheld; ground only if drawn.
- Forced `tool_choice` returns 400 on Opus/Sonnet 5.5: keep `tool_choice: auto` + strict tool and treat a missing tool call as an error.
- The paid endpoint requires a passcode session whenever the server is reachable beyond localhost.
- Images: memory only, metadata stripped before upload, never logged.
