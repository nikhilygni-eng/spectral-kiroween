<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# Requirements: correction workflow

1. WHEN a reading is below the confidence threshold THE SYSTEM SHALL flag it with a dashed halo and text, and offer each alternative as one tap with the answer it would produce.
2. THE SYSTEM SHALL order flagged readings by their effect on the asked answer.
3. WHEN a flagged reading is resolved THE SYSTEM SHALL move to the next one and count the tap.
4. THE SYSTEM SHALL provide a parts editor (type, value, terminals, ground, add/remove) with undo, re-validating and re-simulating on every edit.
5. WHEN topology is edited THE SYSTEM SHALL say the drawing shows the original layout and withdraw layout-specific explanations.
