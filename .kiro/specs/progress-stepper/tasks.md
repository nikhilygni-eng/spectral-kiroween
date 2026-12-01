# Tasks: progress stepper

<!-- Kiro-generated (sess_93d6dcb9, 2026-11-30). Record any edits in KIRO_LOG.md. -->

- [x] 1. Create `prototype/src/progress.ts` — pure `computeProgress` with types (Kiro, 2026-11-30)
- [x] 2. Create `prototype/src/progress.test.ts` — 32 table-driven unit tests (Kiro, 2026-11-30)
- [x] 3. Update `App.tsx` stepper render — use `computeProgress`, badge glyphs, `aria-current`, `data-mark`, accessible `<li>` names (Kiro, 2026-11-30)
- [x] 4. Update `styles.css` — add `.skip`, `.checked`, `[data-mark]` rules; fix mobile selector to also exclude `.checked` (Kiro, 2026-11-30)
- [x] 5. Create `e2e-stepper.mts` — Playwright tests at 1366 px, and 360/390/412 px with correct/incorrect/withheld verdicts, label visibility, overflow, and AT accessible names (Kiro, 2026-11-30)
- [x] 6. Update `package.json` — add `test:progress`, add `e2e-stepper.mts` to `test:e2e` (Kiro, 2026-11-30)
