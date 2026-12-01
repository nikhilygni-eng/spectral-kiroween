# Design: progress stepper

<!-- Kiro-generated (sess_93d6dcb9, 2026-11-30). Record any edits in KIRO_LOG.md. -->

## Files

- `prototype/src/progress.ts` — pure logic, no framework imports
- `prototype/src/progress.test.ts` — 32 table-driven unit tests
- `prototype/src/App.tsx` — renders the `<ol class="steps">` from `computeProgress`
- `prototype/src/styles.css` — `.steps .skip`, `.steps .checked`, `[data-mark]` colour rules
- `prototype/e2e-stepper.mts` — Playwright tests at desktop and three mobile widths

## State machine

`computeProgress` takes four inputs: `source`, `recognizing`, `needsCorrection`, `verdict`.

```
source === "sample" && step ≤ 2  →  skipped
recognizing                       →  step 2 current
verdict !== null                  →  step 5 checked (mark = correct|incorrect|withheld)
needsCorrection                   →  step 3 current
otherwise                         →  step 4 current
steps before current (not skip)   →  done
steps after current               →  future
```

## Accessible names

Each `<li>` carries a plain-text accessible name:
- Skipped steps: `aria-label="Upload: skipped, built-in sample"` / `"Recognize: skipped, built-in sample"`. This overrides the visible `–` glyph that is `aria-hidden`.
- Checked step: `aria-label="Check: correct"` / `"Check: incorrect"` / `"Check: verdict withheld"`. The badge glyph is `aria-hidden`.
- All other steps: no `aria-label` override; screen readers announce the visible label text.

## Mobile label visibility (R5)

The base mobile rule (≤ 600 px) collapses non-current steps to `font-size:0`. It must exclude `.checked` so the "Check" label stays readable after a grade. Rule:

```css
.steps li:not(.now):not(.checked) { font-size:0; gap:0; padding:2px }
```

## Verdict marks

| Verdict kind | CSS class | `data-mark` | Badge | Colour |
|---|---|---|---|---|
| `correct` | `.checked` | `correct` | ✓ | mint (`--ok`) |
| `incorrect` / `close` | `.checked` | `incorrect` | ✗ | coral (`--doubt`) |
| `withheld` / `invalid_input` | `.checked` | `withheld` | ! | amber (`--warn`) |
