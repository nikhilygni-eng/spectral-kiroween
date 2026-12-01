# Kiro session, 29 Nov 2026: Wheatstone bridge grade invalidation

- **Tool:** Kiro IDE 1.4.178, vibe mode, model "auto". Session `sess_62c06102-3260-46ae-ad4a-a56c1db79845`,
  02:56–03:21 UTC, workspace `~/Projects/Spectral-gh` (branch `kiro/resistor-edit-regrade`).
- **Asked:** use the existing `.kiro` specs and the Wheatstone demo to verify that editing a resistor clears the
  previous grade; add a regression test if coverage is missing; rerun the browser and ngspice checks.
- **Kiro did:** read the `answer-grading-safety` and `correction-workflow` specs, `App.tsx`, `PartsEditor.tsx`,
  `grade.ts` and the demo and e2e tests; wrote 7 tests in `core/test/engine-check.test.ts`; marked the work in both
  specs' `tasks.md`; reported core 117/117, demo 33/33 and v6 31/31. No app code was changed.
- **Counts:** `kiro-session-summary.json` (event types, tool calls, files touched; no message text).
- **Exact diff:** `kiro-diff.patch` (sha256 starts `a075dc3c`), committed unchanged.
- **Acceptance:** Kiro's "Review changes" prompt was never answered; Kiro closed the turn as "cancelled (recovered)"
  on restart (1 Dec, 08:43 UTC) with the files left on disk. The owner accepted the changes by instruction on 1 Dec.
- **Independent check (Claude, 29 Nov):** the same diff in a separate worktree: core 117/117, typecheck, demo 33/33,
  v6 31/31 with ngspice 45.2. Claude then added a separate browser test, `prototype/e2e-bridge-regrade.mts` (19/19).
