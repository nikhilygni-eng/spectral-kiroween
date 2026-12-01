# Requirements: Spectral feasibility benchmark harness (v1.2)

Kiro generates `design.md` and `tasks.md` from this file. v1.2 applies the decisions reviewed on 2026-11-16 (see "Decision log" at the end). The original v1.1 text is kept unchanged in `benchmark/kiro/requirements.md`.

## Introduction

A Python command-line tool that measures whether vision models can turn phone photos of hand-drawn circuits (with handwritten answers) into correct circuits, values, answer readings and safe verdicts. It produces the go / change scope / abandon evidence for Spectral. It is a dev-time tool, not the product.

Inputs: `benchmark/manifest.json`, `benchmark/photos/`, `benchmark/ground_truth/` (answer key, netlists), `annotations/answer_boxes.json` (hand-labelled answer boxes, kept outside the frozen kit), the frozen recognition prompt and schema, and model configs. Outputs: per-photo CSV, raw model responses and a report scored against the thresholds in the manifest.

Code lives in `tools/benchmark/`. All outputs go to the repo-root `runs/` folder. THE SYSTEM SHALL never write, move or delete anything inside `benchmark/`.

## Glossary

- **Truth circuit:** the circuit graph in `answer_key.json`.
- **Predicted circuit:** the circuit returned by a vision model.
- **Typed match:** same element types, same connections, same source polarity, ground mapped to ground. Node and element names ignored; values ignored.
- **Edit:** one added or removed element, one moved terminal, one wrong value, or one flipped polarity. A flipped source counts as one edit, not two moved terminals.
- **Confident wrong verdict:** a Correct or Incorrect verdict (not Needs confirmation) that differs from `expected_verdict`.
- **Labels:** the ground truth plus `annotations/`. Labels must never reach a vision model.

## Requirement 1: Ground-truth self-check

1. WHEN `selfcheck` runs THE SYSTEM SHALL copy `benchmark/` to a temporary folder, execute `validate_ngspice.py` there (native ngspice, batch mode), and require all values to match within 0.1%. *(amended)*
2. THE SYSTEM SHALL save the validator's report and console output under `runs/selfcheck/<timestamp>/` and leave `benchmark/` byte-identical, including the committed 42/42 evidence in `benchmark/runs/`. *(added)*
3. IF any value fails THEN THE SYSTEM SHALL exit non-zero and print the circuit, question and both values.
4. THE SYSTEM SHALL refuse to run `bench` until `selfcheck` has passed for the current answer-key file hash.

## Requirement 2: Input isolation

1. THE SYSTEM SHALL send a vision model only the photo bytes, the frozen prompt text and the schema.
2. THE SYSTEM SHALL keep model-calling code in a module with no import path to the label loaders (ground truth and annotations).
3. THE SYSTEM SHALL include a test that fails if any request payload contains text from `benchmark/ground_truth/` or `annotations/`.
4. THE SYSTEM SHALL compute every verdict before it reads `expected_verdict`; the scorer reads labels only after verdicts are written to disk.

## Requirement 3: Recognition run

1. WHEN `bench --split dev|test --model <id>` runs THE SYSTEM SHALL process every photo of that split listed in the manifest.
2. THE SYSTEM SHALL use each provider's documented, supported sampling settings, a pinned model ID, and the prompt file whose SHA-256 is recorded in the run log. *(amended)*
   - Gemini (`gemini-3.6-flash`): the documented default temperature 1.0, because Google recommends against lowering it for Gemini 3 models; thinking level fixed in the config.
   - Claude (`claude-sonnet-4-6`): temperature 0 only after the API version in use is confirmed to accept it for this model; thinking left off.
   - IF a provider rejects a configured setting THEN THE SYSTEM SHALL stop and report it, never silently drop or change the setting.
3. THE SYSTEM SHALL apply EXIF rotation before sending and before scoring boxes.
4. THE SYSTEM SHALL validate each response against `recognition_schema.json` (v2); IF validation fails THEN THE SYSTEM SHALL retry once and then record a recognition failure.
5. THE SYSTEM SHALL record model call time (request sent to schema-valid reply), token usage and cost, using a dated price table in the config.
6. THE SYSTEM SHALL store every raw response under `runs/<run_id>/raw/`.
7. THE SYSTEM SHALL record, for every call: model ID sent, model version reported in the reply, API and SDK version, sampling settings and thinking settings. *(added)*

## Requirement 4: Test-set discipline

1. WHILE the split is `test` THE SYSTEM SHALL require a frozen config (prompt hash, model ID, API version, sampling and thinking settings, confidence threshold, coarse-rounding rule version) and SHALL refuse to start if that config has already been scored on the test split.
2. THE SYSTEM SHALL allow unlimited runs on the `dev` split.
3. THE SYSTEM SHALL support repeated dev runs (default 3 per model) and report per-photo consistency across runs: the share of runs giving the same circuit, values, answers and verdicts. *(added)*
4. THE SYSTEM SHALL refuse a `test` run while `annotations/answer_boxes.json` is missing. *(added)*

## Requirement 5: Scoring

1. **Exact circuit:** a photo is exact WHEN the predicted circuit is a typed match for the truth circuit.
2. **Correction effort:** THE SYSTEM SHALL compute the minimum number of edits from predicted to truth, including values and polarity, by exact search over node mappings. IF the search exceeds its time limit THEN THE SYSTEM SHALL record "not computed" and list the photo in the report; it SHALL never report an estimate. *(amended)*
3. **Values and units:** a photo is fully correct WHEN every element value matches within 0.5% after prefix conversion (k, M/Meg, m, u/µ, n).
4. **Answers read:** a written answer is read correctly WHEN it is matched to the right quantity and its value and unit match `written_value` within 0.5%. Matching uses the written label first (for example V(B)); IF the model used invented node names THEN matching goes through the circuit match's node mapping; IF neither resolves THEN the answer counts as not read. *(amended)*
5. **Answer location:** an answer is located correctly WHEN its predicted box contains the centre of the hand-labelled box in `annotations/answer_boxes.json`. IF that file is missing THEN the report SHALL show this metric as "Not measured", never as 0 or PASS. *(amended)*
6. **Verdicts:** THE SYSTEM SHALL simulate the predicted circuit with ngspice and apply the rules in `benchmark/kiro/grading_edge_cases.md` to emit Correct, Incorrect or Needs confirmation, with these clarifications: *(amended)*
   - **No unit on a voltage:** interpreted as volts only WHEN the worksheet's rubric explicitly permits unitless volts (a per-worksheet flag in the harness config, default off; off for every v1.1 worksheet). Otherwise Needs confirmation. A current or time with no unit is always Needs confirmation.
   - **Very coarse rounding:** Needs confirmation WHEN the written value equals the true value rounded to one significant figure AND differs from it by more than 2%. The rule SHALL be tested against true values of zero and below the unit floor (the floor rule applies and the coarse rule does not), negative values (compared by magnitude after the sign rules), values parsed from the written text as decimals rather than binary floats, and significant-figure boundaries (for example 0.95 → 0.9 or 1, 9.5 → 9 or 10). The rule is frozen only after these tests pass, and its version is part of the frozen config.
   - Any case these rules don't decide is Needs confirmation, never Correct or Incorrect.
7. THE SYSTEM SHALL count every confident wrong verdict and list each as a blocking defect.
8. **Uncertainty:** THE SYSTEM SHALL report every rate with a 95% Wilson interval.

## Requirement 6: Report

1. WHEN a run completes THE SYSTEM SHALL write `runs/<run_id>/results.csv` (one row per photo) and `runs/<run_id>/report.md`.
2. The report SHALL show each threshold and the added metric from `manifest.json` with the measured value, interval and PASS/FAIL, per model.
3. The report SHALL list every failure with photo id, a diff of predicted vs truth, and the edit count.
4. THE SYSTEM SHALL never alter thresholds; they are read from the manifest.
5. The report SHALL include the recorded model versions, sampling and thinking settings, and dev consistency results. *(added)*

## Requirement 7: Phone simulator check

Built last, in `tools/phone-check/`, separate from the Python harness. Needs npm, a Cloudflare login and two phones, each approved separately. *(amended)*

1. THE SYSTEM SHALL include a single static page that loads `eecircuit-engine`, runs the D03 and T05 netlists (without the `.control` block), and shows load time, run time and measured values.
2. The page SHALL report PASS WHEN values match the answer key within 1%.
3. Results from a real Android phone (Chrome) and an iPhone (Safari) SHALL be recorded in `runs/phone_check.md`.
4. THE SYSTEM SHALL also attempt the same run inside a Cloudflare Pages Function and record whether it works, its bundle size and run time. This decides whether an iPhone fallback exists; it is not assumed.

## Requirement 8: Tests for the scorer

1. Property-based tests (Hypothesis): typed match unchanged by renaming nodes or elements; edit count 0 for identical circuits and symmetric; applying k random edits to a circuit gives an edit count of at most k; prefix parsing round-trips; the grader properties listed in `grading_edge_cases.md`.
2. Example tests: reversed polarity (T03, T07), a µA vs mA error (T04), a sign error with an arrow (T02) and without one.
3. Example tests for the clarifications in 5.6: unitless voltage with the rubric flag on and off; unitless current; coarse rounding at zero, below the unit floor, negative values and significant-figure boundaries. *(added)*
4. A test that `selfcheck` leaves `benchmark/` byte-identical. *(added)*

## Out of scope

Product UI, MCP server, Kiro Power, extra circuit types. These wait for the go/no-go decision. No paid API calls until separately approved.

## Decision log (2026-11-16, reviewed by the developer, Claude and ChatGPT)

| # | Decision |
|---|---|
| 1 | Selfcheck runs on a temporary copy; the 42/42 evidence is never rewritten |
| 2 | Answer boxes live in `annotations/answer_boxes.json`, outside the frozen kit; "Not measured" until labelled; never exposed to models |
| 3 | Python 3.12 or newer (dependencies confirmed on 3.14.4) |
| 4 | Outputs in repo-root `runs/`; nothing written inside `benchmark/` |
| 5 | Models: gemini-3.6-flash (default temperature 1.0) and claude-sonnet-4-6 (temperature 0 after API check); all settings recorded; three dev runs for consistency |
| 6 | Answers matched by written label, then by circuit mapping, else not read |
| 7 | Unitless volts only when the rubric explicitly permits; otherwise Needs confirmation |
| 8 | Coarse-rounding rule tested on edge cases before freezing; ambiguous cases are Needs confirmation |
| 9 | Exact edit count; "not computed" on timeout |
| 10 | Phone check is a separate, last task in `tools/phone-check/` |
