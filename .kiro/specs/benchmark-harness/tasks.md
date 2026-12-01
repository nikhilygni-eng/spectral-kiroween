# Implementation Plan: Spectral Benchmark Harness

## Overview

These tasks implement the benchmark harness in `tools/benchmark/` as specified in `requirements.md` (v1.2) and `design.md`. They are ordered so each task builds on a stable foundation: package structure first, then the data pipeline, then model clients, then scoring and reporting, and finally the phone check.

After each completed task, append one line to `KIRO_LOG.md`: date, Kiro feature used, what happened, commit hash.

## Tasks

- [x] 0. Package skeleton and isolation test
  - [x] 0.1 Create `tools/benchmark/` directory tree with empty `__init__.py` files matching the layout in `design.md`: top-level package, `config/`, `models/`, `labels/`, `circuit/`, `grader/`, `scorer/`, `report/`, `tests/`, `configs/`
  - [x] 0.2 Create empty stub `.py` files for every module listed in `design.md` (each file contains only a module docstring and no imports for now)
  - [x] 0.3 Write `tools/benchmark/tests/test_isolation.py`: walk the AST of every `.py` file under `tools/benchmark/models/` using `ast.parse` + `ast.walk`; collect all `Import` and `ImportFrom` nodes; assert none resolve (by absolute module path) to `tools.benchmark.labels`, `tools.benchmark.circuit.matcher`, or `tools.benchmark.circuit.netlist`
  - [x] 0.4 Run `pytest tools/benchmark/tests/test_isolation.py` and confirm it passes (all modules are empty so no forbidden imports exist)
  - [x] 0.5 Add a `pyproject.toml` or `pytest.ini` under `tools/benchmark/` configuring pytest to discover `tests/` and setting `pythonpath = tools`

- [x] 1. Selfcheck wrapper
  - [x] 1.1 Implement `tools/benchmark/selfcheck.py`: the `SelfcheckResult` dataclass (`passed`, `answer_key_sha256`, `report_path`, `console_output`) and `run_selfcheck(benchmark_dir, runs_dir)` function
  - [x] 1.2 In `run_selfcheck`: copy `benchmark/` to `tempfile.mkdtemp()` using `shutil.copytree`; run `validate_ngspice.py --kit <tmpdir>` via `subprocess.run` with `capture_output=True, timeout=600`; always clean up the temp dir in a `finally` block
  - [x] 1.3 Save console output to `runs/selfcheck/<timestamp>/console.log` and the validator's report to `runs/selfcheck/<timestamp>/ngspice_validation.md`; write `runs/selfcheck/<timestamp>/manifest.json` with `answer_key_sha256` (SHA-256 of `benchmark/ground_truth/answer_key.json`) and `passed` flag
  - [x] 1.4 Before calling `shutil.copytree`, compute a SHA-256 hash of every file in `benchmark/` recursively and store as `pre_snapshot: dict[str, str]` (relative path → hex hash). After the subprocess returns, re-hash every file in the original `benchmark/` directory (not the temp copy) and compare to `pre_snapshot`; raise `AssertionError` listing changed/added/removed paths if any difference is found. The temp copy may contain new files from the validator — this is expected and not an error. Do not use `filecmp.dircmp` (it does not recursively compare file bytes without additional traversal, and comparing original to temp copy always shows differences).
  - [x] 1.5 Wire `selfcheck` sub-command in `cli.py`; exit non-zero when `SelfcheckResult.passed` is False; print circuit, question and both values on failure (parse from the validator's markdown report)
  - [x] 1.6 Implement the answer-key hash gate in `cli.py bench`: read the last selfcheck `manifest.json` from `runs/selfcheck/`; refuse to start `bench` if no passing selfcheck exists for the current `answer_key_sha256`
  - [x] 1.7 Write `tools/benchmark/tests/test_selfcheck.py`: call `run_selfcheck` against the real `benchmark/` directory (using the installed ngspice); assert `passed=True`; assert `benchmark/` is byte-identical before and after: snapshot SHA-256 hashes of all files under `benchmark/` before calling `run_selfcheck`, then re-snapshot after and assert the two dicts are equal (same keys, same hashes); also assert the temp directory no longer exists after the call

- [x] 2. Prefix and unit parser with property-based tests
  - [x] 2.1 Implement `parse_value(text: str, element_type: ElementType) -> float` in `tools/benchmark/circuit/parser.py`: handle SI prefixes k/K (10³), Meg/meg (10⁶ for all types), m/M (10⁻³ milli for all element types — ngspice never treats M as mega), u/µ (10⁻⁶), n (10⁻⁹); raise `ValueError` on unrecognised prefix; raise `AmbiguousPrefixError` (subclass of `ValueError`) when a bare `M` appears on a resistor value where the student likely meant mega, so the caller can flag the answer Needs confirmation with the hint "Written 'M' interpreted as milli by ngspice — did you mean Meg?"
  - [x] 2.2 Implement `format_value(value: float, unit: str) -> str` that serialises an SI float back to a human-readable string with the most appropriate prefix (used in round-trip tests)
  - [x] 2.3 Write Hypothesis property tests in `tools/benchmark/tests/test_parser.py`: round-trip (`parse_value(format_value(v, unit), type) ≈ v` within 1 ppb); all SI prefixes parse to the correct power of 10; `M` on any element type parses as milli (10⁻³); invalid prefix raises `ValueError`; example tests: `parse_value("1M", ElementType.resistor)` raises `AmbiguousPrefixError`; `parse_value("1Meg", ElementType.resistor)` returns 1e6; `parse_value("1m", ElementType.capacitor)` returns 1e-3

- [x] 3. Circuit model, truth loader and schema converter
  - [x] 3.1 Implement `tools/benchmark/circuit/model.py`: `Element`, `Circuit`, `Answer` dataclasses exactly as specified in `design.md`; use `dataclasses.dataclass` with type hints; no mutable defaults
  - [x] 3.2 Implement `tools/benchmark/labels/truth.py`: `load_answer_key(path: Path) -> dict` reads `benchmark/ground_truth/answer_key.json`; `load_netlist(path: Path) -> str` reads a `.cir` file; `get_circuit(circuit_id: str, answer_key: dict) -> Circuit` constructs a `Circuit` from the answer-key graph entry
  - [x] 3.3 Add full schema v2 validation to `circuit/parser.py`: `validate_schema(raw: dict) -> None` using `jsonschema.validate` against `benchmark/kiro/recognition_schema.json`; call this in `parse_recognition`
  - [x] 3.4 Implement `parse_recognition(raw: dict) -> tuple[Circuit, list[Answer]]` in `circuit/parser.py`: call `validate_schema`; convert each element using `parse_value`; map `node_1`/`node_2` from the schema; return `Circuit` and `Answer` list
  - [x] 3.5 Extend `test_parser.py` with example tests: a valid schema v2 JSON object round-trips through `parse_recognition` with expected field values; an invalid schema raises `jsonschema.ValidationError`

- [ ] 4. Typed-graph matcher and edit-count search with property-based tests
  - [ ] 4.1 Implement `build_graph(circuit: Circuit) -> nx.MultiGraph` in `tools/benchmark/circuit/matcher.py`: one node per circuit node with `is_ground` attribute; one edge per element with `element_type`, `polarity` (+1/-1/None), `value`, `name` attributes
  - [ ] 4.2 Implement `typed_match(predicted: Circuit, truth: Circuit) -> dict[str, str] | None` using `networkx.algorithms.isomorphism.MultiGraphMatcher` (the correct VF2 implementation for `nx.MultiGraph`; `GraphMatcher` handles only `nx.Graph` and must not be used); node match: ground↔ground only; edge match: `element_type` must match, polarity (source terminal orientation) must match for voltage sources
  - [ ] 4.3 Implement `_edit_count_worker` as a module-level function (picklable): enumerate all node bijections (ground fixed), compute added + removed + moved terminals + wrong values (>0.5%) + flipped polarity (1 edit per source) per bijection, put the minimum into a `multiprocessing.Queue` before returning (not a return value, because the process is terminated on timeout)
  - [ ] 4.4 Implement `edit_count(predicted: Circuit, truth: Circuit, timeout_s: float = 5.0) -> EditCountResult` using `multiprocessing.Process` directly: start the worker with a `multiprocessing.Queue` for the result; call `worker.join(timeout=timeout_s)`; if `worker.is_alive()` after join, call `worker.terminate()`, `worker.join(timeout=2.0)`, then `worker.kill()` + `worker.join()` if still alive; return `EditCountResult(count=None, timed_out=True)` on timeout; never use `ProcessPoolExecutor` (its `shutdown(wait=True)` on `__exit__` blocks indefinitely when a worker never exits)
  - [ ] 4.5 Write Hypothesis property tests in `tools/benchmark/tests/test_matcher.py`: rename-invariant typed match; edit count 0 for identical circuits; edit count symmetric; k random edits → count ≤ k
  - [ ] 4.6 Add example tests to `test_matcher.py`: T03 reversed polarity (`typed_match` returns None, edit count = 1); T07 reversed polarity (same); T04 value error — µA vs mA factor 1000 (`typed_match` matches on type, edit count = 1); two resistors in parallel between the same two nodes: `typed_match` finds a match and `MultiGraphMatcher` correctly handles the two parallel edges preserving source orientation; edit count = 0 when both resistors have the same value
  - [ ] 4.7 Add a non-terminating worker test to `test_matcher.py`: construct a mock `_edit_count_worker` that never puts a result in the queue; call `edit_count` with a 0.5 s timeout; assert it returns `EditCountResult(timed_out=True)` within 4 s wall-clock; assert no child processes are leaked (check via `multiprocessing.active_children()`)

- [ ] 5. Netlist writer and ngspice wrapper with conformance test
  - [ ] 5.1 Implement `to_netlist(circuit, analysis, questions=None, tran_step="1us", tran_stop="10ms") -> str` in `tools/benchmark/circuit/netlist.py`: sort elements by name; format megaohm as `Meg` (never `M`); DC → `.control\nop\nprint all\n.endc`; transient → `.control\ntran <step> <stop>\n` + `.meas` statements for question timestamps + `print all\n.endc`; never reference or copy frozen truth netlists
  - [ ] 5.2 Implement `tools/benchmark/circuit/ngspice.py`: `NgspiceError(message, raw_output)` exception; `run_ngspice(netlist_path, ngspice_exe="ngspice", timeout_s=60.0) -> dict[str, float]`; call `ngspice -b <path>` via `subprocess.run(capture_output=True, timeout=timeout_s)`; parse using the same regex as `validate_ngspice.py`; raise `NgspiceError` on non-zero exit, timeout, or missing executable
  - [ ] 5.3 Write `tools/benchmark/tests/test_ngspice.py`: for each of the 15 truth circuits (D01–D05, T01–T10), call `to_netlist` on the truth `Circuit`, write to a temp file, run through `run_ngspice`, assert every reference answer in `answer_key.json` matches within 0.1% (42 values total)

- [ ] 6. Grader rules with property and edge-case tests
  - [ ] 6.1 Implement `tools/benchmark/grader/rules.py`: `Verdict` literal, `VerdictResult` dataclass, `grade_answer(...)` applying all 13 rules in order as specified in `design.md`; use `Decimal` or exact arithmetic for the significant-figure boundary check
  - [ ] 6.2 Implement `tools/benchmark/grader/answers.py`: `match_answers(model_answers, questions, node_mapping)` with the three-step matching strategy (written label → circuit-map → not read) as specified in `design.md`; note this function is called only in the Score phase after all verdict files are durable on disk — it must not be called from `grader/rules.py` or from the simulate-and-grade pipeline; add a module-level docstring stating this invariant; add an assertion in `test_isolation.py` that no file under `grader/` imports `labels/truth` or `labels/annotations`
  - [ ] 6.3 Implement `tools/benchmark/grader/location.py`: `is_located(predicted_box, truth_box) -> bool` using strict containment of the truth-box centre within the predicted box
  - [ ] 6.4 Write Hypothesis property tests in `tools/benchmark/tests/test_grader.py`: tolerance symmetry; prefix-conversion invariance; `circuit_ok=False` always yields Needs confirmation; increasing `|written − true|` from Incorrect never yields Correct
  - [ ] 6.5 Add edge-case example tests (req 8.3): unitless voltage with `unitless_volts_ok=True` → Correct; unitless voltage with `unitless_volts_ok=False` → Needs confirmation; unitless current → Needs confirmation; unitless time → Needs confirmation; coarse rounding at zero (unit floor applies); coarse rounding below unit floor; negative true value; sig-fig boundary 0.95 (rounds to 0.9 or 1); sig-fig boundary 9.5 (rounds to 9 or 10); 1000× off same dimension → Needs confirmation + hint "check mA vs µA"; wrong dimension → Needs confirmation
  - [ ] 6.6 Add sign/arrow example tests: T02 sign error with confidently-read arrow → Incorrect; T02 sign error without arrow → Needs confirmation

- [ ] 7. Model clients — gemini-3.6-flash, claude-sonnet-4-6, fake provider
  - [ ] 7.1 Implement `tools/benchmark/models/base.py`: `RecognitionRequest`, `RecognitionResponse` dataclasses and `ModelClient` abstract base class as specified in `design.md`; no imports from `labels/`, `circuit/matcher`, or `circuit/netlist`
  - [ ] 7.2 Implement `tools/benchmark/models/fake.py`: `FakeClient(ModelClient)` taking `predictions: dict[str, dict]`; returns pre-baked schema v2 responses keyed by photo_id; zero network calls
  - [ ] 7.3 Implement `tools/benchmark/models/gemini.py`: `GeminiClient(ModelClient)` using `google-genai` SDK; apply EXIF rotation via Pillow before sending; temperature 1.0; thinking level from config; raise `ProviderSettingRejectedError` if the API rejects any configured setting; record `model_version_reported` from reply metadata
  - [ ] 7.4 Implement `tools/benchmark/models/claude.py`: `ClaudeClient(ModelClient)` using `anthropic` SDK; temperature 0; thinking off; same EXIF rotation and `ProviderSettingRejectedError` pattern; record model version from reply headers/body
  - [ ] 7.5 Record per call in all clients: `model_id_sent`, `model_version_reported`, `api_version`, `sdk_version`, `sampling_settings`, `thinking_settings`, `call_time_s`, `prompt_tokens`, `completion_tokens`, `cost_usd` (using the price table in the config)
  - [ ] 7.6 Re-run `test_isolation.py` and confirm it still passes after implementing all model clients

- [ ] 8. Frozen config and test ledger
  - [ ] 8.1 Write `tools/benchmark/configs/gemini-3.6-flash.json` with all required fields: `provider`, `model_id`, `api_version` ("TBD"), `sdk`, `sdk_version` ("TBD"), `sampling.temperature=1.0`, `thinking.level="default"`, `coarse_rounding_rule_version="v1"`, `unitless_volts_ok=false`
  - [ ] 8.2 Write `tools/benchmark/configs/claude-sonnet-4-6.json` with equivalent fields; `sampling.temperature=0` (note: confirm before first run), thinking off; same coarse rounding and unitless flags
  - [ ] 8.3 Implement `tools/benchmark/config/loader.py`: `ProviderConfig` dataclass; `load_config(path: Path) -> ProviderConfig`; `config_sha256(config: ProviderConfig) -> str` computing SHA-256 over canonical JSON (sorted keys, no whitespace)
  - [ ] 8.4 Implement `tools/benchmark/scorer/ledger.py`: `LedgerEntry` dataclass; `read_ledger`, `append_ledger` (atomic write via `.tmp` + `os.replace`, file-locked via `fcntl.flock(fd, fcntl.LOCK_EX)` from the Python stdlib — no third-party package required on Linux), `has_test_run`; ledger path is `runs/test_ledger.json`
  - [ ] 8.5 Wire test-split deduplication in `cli.py bench`: call `has_test_run(ledger_path, config_sha256)` and refuse with an error message if True; also refuse `bench --split test` when `annotations/answer_boxes.json` is missing
  - [ ] 8.6 Write `tools/benchmark/tests/test_ledger.py`: append two entries, read back, assert both present; attempt test-split with the same config hash twice, assert second attempt is refused; simulate concurrent appends (two threads) and assert both entries appear

- [ ] 9. Scoring
  - [ ] 9.1 Implement `wilson_95(successes: int, n: int) -> WilsonInterval` in `tools/benchmark/scorer/metrics.py` using the formula in `design.md` (z=1.96); `n=0` → `[0,1]`; `p=0` and `p=1` handled without NaN
  - [ ] 9.2 Implement `BenchmarkMetrics` dataclass and `compute_metrics(photo_results, has_annotations, dev_runs=None) -> BenchmarkMetrics`: exact circuit rate; correction effort histogram (timed-out photos listed separately); values correct rate; answers read rate; answer location rate (or `None` when annotations missing); confident wrong verdict count and list; Wilson 95% CIs for all rates
  - [ ] 9.3 Implement dev consistency in `compute_metrics`: when `dev_runs` is provided, compute per-photo fraction of runs agreeing on circuit, values, answers and verdicts
  - [ ] 9.4 Confirm and document with a test that `compute_metrics` never loads `answer_key.json`, `annotations/answer_boxes.json`, or any file under `benchmark/ground_truth/` directly; it receives only `photo_results` (a list of `PhotoResult` dataclasses already populated by the Score phase); assert in `test_e2e.py` that `compute_metrics` is called only after all `PhotoResult.verdict_file_path` values point to existing files on disk

- [ ] 10. End-to-end dry run
  - [ ] 10.1 Write `tools/benchmark/tests/test_e2e.py`: build three sets of synthetic `FakeClient` predictions from truth circuits — perfect (exact typed match, exact values, exact answers), one-edit (one element wrong value), two-edit (two elements wrong)
  - [ ] 10.2 Run the full pipeline with FakeClient for each set (predict → simulate+grade → score → report); assert no file inside `benchmark/` is written or deleted
  - [ ] 10.3 Assert verdict files exist under `runs/<run_id>/verdicts/<photo_id>.json` before the Score phase begins: use a mock or monkeypatch on `labels/truth.py` that records when it is first called; assert it is never called before all per-photo verdict files exist on disk; additionally assert that neither `circuit/matcher.py` nor `grader/answers.py` is imported or called during the simulate-and-grade phase for any photo
  - [ ] 10.4 Assert perfect predictions: exact circuit rate = 1.0, edit count = 0 for all photos, values correct rate = 1.0, answers read rate = 1.0, zero confident wrong verdicts
  - [ ] 10.5 Assert one-edit predictions: edit count = 1 for each edited photo; exact circuit rate = 0 for value-only edits that do not break the typed match vs. 0 for topology edits
  - [ ] 10.6 Re-run `test_isolation.py` and confirm it still passes

- [ ] 11. Report
  - [ ] 11.1 Implement `write_results_csv(photo_results, output_path)` in `tools/benchmark/report/writer.py`: one row per photo with columns `photo_id, circuit, split, drafter, exact_circuit, edit_count, values_correct, answers_read, answer_location, verdict_[Q1..Qn], model_version_reported, call_time_s, prompt_tokens, completion_tokens`
  - [ ] 11.2 Implement `write_report_md(metrics, manifest_thresholds, model_configs, run_meta, output_path)`: section 1 — run metadata (model IDs, versions reported, sampling, thinking, prompt SHA-256, timestamp); section 2 — threshold table with measured value, 95% Wilson interval, PASS/FAIL (thresholds read from manifest, never hardcoded); section 3 — confident wrong verdicts list; section 4 — per-photo failures with predicted vs truth circuit diff and edit count; section 5 — dev consistency table (if dev split)
  - [ ] 11.3 Assert in `test_e2e.py` that the report for the perfect prediction set shows all PASS and an empty confident-wrong-verdicts section
  - [ ] 11.4 Assert that `write_report_md` never modifies threshold values (the written thresholds match the manifest verbatim)

- [ ] 12. Phone check page and Cloudflare Pages Function
  - [ ] 12.1 Create `tools/phone-check/` directory; write a static `index.html` that loads `eecircuit-engine`, runs the D03 and T05 netlists without a `.control` block, and displays load time, run time and measured values
  - [ ] 12.2 Add PASS/FAIL logic to the page: compare each measured value against the D03 and T05 reference answers from `answer_key.json` (hard-coded into the page, not fetched from `benchmark/`) within 1%; display PASS or FAIL per value
  - [ ] 12.3 Attempt to implement the same run inside a Cloudflare Pages Function (`tools/phone-check/functions/`); record whether `eecircuit-engine` is importable in the Pages Function environment, the bundle size, and the run time
  - [ ] 12.4 Document results in `runs/phone_check.md`: Android phone (Chrome) result, iPhone Safari result, Cloudflare Pages Function result (success/fail, bundle size, run time); note whether a Safari fallback exists

## Task Dependency Graph

```json
{
  "waves": [
    ["0"],
    ["1", "2"],
    ["3"],
    ["4"],
    ["5"],
    ["6"],
    ["7"],
    ["8"],
    ["9"],
    ["10"],
    ["11"],
    ["12"]
  ]
}
```

Tasks 1 and 2 can begin in parallel after Task 0. Task 12 is independent of the Python harness and can be built last. All tasks 1–11 must be complete before claiming the harness is production-ready for a test-split run.

## Notes

- No paid API calls in any task. Task 7 (model clients) is implemented and unit-tested using the `FakeClient`. Real Gemini and Claude calls require a separate approval.
- Task 5's `test_ngspice.py` requires `ngspice` on `PATH`. Run with `pytest -m ngspice` (add a custom marker) to skip on machines without ngspice.
- Task 1's `test_selfcheck.py` similarly requires ngspice; use the same marker.
- The `.venv/` at repo root is git-ignored. Install harness dependencies into it: `pip install networkx hypothesis pytest google-genai anthropic Pillow jsonschema`. (No `filelock` needed — ledger locking uses stdlib `fcntl`.)
- `tools/benchmark/configs/*.json` files have placeholder `"TBD"` for `api_version` and `sdk_version`. These must be filled before the first real `bench --split test` run.
- Coarse-rounding rule version `"v1"` is frozen in the config. Any change to the rule requires bumping the version string and creating a new config file, which prevents accidental re-scoring of the test split under different rules.
