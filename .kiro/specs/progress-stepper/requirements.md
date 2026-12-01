# Requirements: progress stepper

<!-- Kiro-generated (sess_93d6dcb9, 2026-11-30). Record any edits in KIRO_LOG.md. -->

R1. WHEN an answer has been checked and the circuit remains unchanged THE SYSTEM SHALL show step 5 "Check" as the current step regardless of the verdict kind (correct, incorrect, withheld, or invalid input).

R2. Step 5 SHALL show a checkmark (✓) for a correct verdict, a cross (✗) for an incorrect or close verdict, and an exclamation mark (!) for a withheld or invalid-input verdict. Each state SHALL have an appropriate accessible name announced by screen readers.

R3. WHEN the circuit was loaded from a built-in sample (source = "sample") steps 1 "Upload" and 2 "Recognize" SHALL be shown as skipped, not completed. Their accessible names SHALL state the reason: "Upload: skipped, built-in sample" and "Recognize: skipped, built-in sample".

R4. WHEN the circuit changes after a check (verdict cleared by an edit) THE SYSTEM SHALL return to step 3 if validation errors, unconfirmed parts, or unresolved junctions remain; otherwise to step 4.

R5. The stepper SHALL produce no horizontal overflow at viewport widths of 320, 360, 390, and 412 px. The current step's label text SHALL remain visible at all those widths. The constraint applies after every verdict kind.

R6. Progress SHALL be computed by a pure exported function `computeProgress` in `prototype/src/progress.ts`, with no React or DOM imports.
