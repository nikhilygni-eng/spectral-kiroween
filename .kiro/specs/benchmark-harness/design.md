# Design Document: Spectral Benchmark Harness

## Overview

A Python CLI tool (`tools/benchmark/`) that measures whether vision models can read phone photos of hand-drawn circuits with handwritten answers correctly and safely. It produces go / change scope / abandon evidence for the Spectral product ("AI reads, SPICE decides"). It is a dev-time tool, not the product.

The harness runs in four sequential phases per photo: **Predict → Simulate and grade → Score → Report**. Verdicts are written to disk before any ground-truth label is read by the scorer, enforcing the input-isolation guarantee at the data-flow level and not just at the import level.

## Architecture

```mermaid
graph TD
    subgraph "Predict phase"
        P1[cli.py bench] --> P2[config/loader.py]
        P2 --> P3[models/*.py]
        P3 --> P4[runs/run_id/raw/]
    end

    subgraph "Simulate and grade phase — NO truth labels"
        P4 --> G1[circuit/parser.py]
        G1 --> G2[circuit/netlist.py]
        G2 --> G3[circuit/ngspice.py]
        G3 --> G4[grader/rules.py — predicted sim values only]
        G4 --> G7[runs/run_id/verdicts/]
    end

    subgraph "Score phase — labels read only after all verdicts on disk"
        G7 --> S1{All verdict files durable?}
        S1 -->|Yes| S2[labels/truth.py]
        S1 -->|Yes| S3[labels/annotations.py]
        S2 --> S4a[circuit/matcher.py — typed match predicted vs truth]
        S4a --> S4b[grader/answers.py — map recognised answers to truth questions]
        S4b --> S4c[grader/location.py — box containment]
        S3 --> S4c
        S4c --> S4[scorer/metrics.py]
        S4 --> S5[scorer/ledger.py]
    end

    subgraph "Report phase"
        S5 --> R1[report/writer.py]
        R1 --> R2[runs/run_id/results.csv]
        R1 --> R3[runs/run_id/report.md]
    end

    subgraph "Selfcheck"
        SC1[selfcheck.py] --> SC2[tmp copy of benchmark/]
        SC2 --> SC3[validate_ngspice.py --kit tmpdir]
        SC3 --> SC4[runs/selfcheck/timestamp/]
    end
```

The critical isolation constraint: `models/` has no import path to `labels/`, `circuit/matcher.py`, or `circuit/netlist.py`. `test_isolation.py` enforces this by walking AST import graphs at test time.

## Module Layout

```
tools/benchmark/
  __init__.py
  cli.py                    # entry point: selfcheck / bench sub-commands
  selfcheck.py              # copies benchmark/ to tmp, runs validate_ngspice.py there
  config/
    __init__.py
    loader.py               # reads versioned JSON configs; validates; computes SHA-256
    models.py               # provider config dataclasses
  models/                   # model clients — NO import of labels/ or circuit/matcher or circuit/netlist
    __init__.py
    base.py                 # abstract ModelClient
    gemini.py               # google-genai SDK adapter
    claude.py               # anthropic SDK adapter
    fake.py                 # fake provider for tests
  labels/                   # label loaders — NEVER imported by models/
    __init__.py
    truth.py                # loads answer_key.json and netlists
    annotations.py          # loads annotations/answer_boxes.json
  circuit/
    __init__.py
    model.py                # Element, Circuit dataclasses
    parser.py               # schema v2 JSON → Circuit; prefix conversion
    netlist.py              # Circuit → SPICE netlist string; fresh .control block
    matcher.py              # typed-graph isomorphism + edit-count search
    ngspice.py              # subprocess wrapper
  grader/
    __init__.py
    rules.py                # verdict rules per grading_edge_cases.md + req 5.6
    answers.py              # answer matching
    location.py             # box-containment check
  scorer/
    __init__.py
    metrics.py              # all rate metrics + Wilson 95% CI
    ledger.py               # runs/test_ledger.json read/write
  report/
    __init__.py
    writer.py               # results.csv + report.md
  tests/
    test_isolation.py
    test_selfcheck.py
    test_parser.py
    test_matcher.py
    test_grader.py
    test_ngspice.py
    test_ledger.py
    test_e2e.py
  configs/
    gemini-3.6-flash.json
    claude-sonnet-4-6.json
```

## Components and Interfaces

### cli.py — Entry Point

**Purpose**: Parses sub-commands and coordinates the four phases.

```python
# Sub-commands
def selfcheck() -> None: ...
def bench(split: Literal["dev", "test"], model: str,
          runs: int = 3, dry_run: bool = False) -> None: ...
```

**Responsibilities**:
- `selfcheck`: delegate to `selfcheck.py`; exit non-zero on failure
- `bench`: load config, verify selfcheck passed for current answer-key hash, check ledger for test-split deduplication, iterate photos, coordinate all four phases, write ledger entry on completion
- Refuse `bench --split test` if `annotations/answer_boxes.json` is missing

### selfcheck.py

**Purpose**: Verifies the frozen benchmark kit is internally consistent.

```python
def run_selfcheck(benchmark_dir: Path, runs_dir: Path) -> SelfcheckResult: ...

@dataclass
class SelfcheckResult:
    passed: bool
    answer_key_sha256: str
    report_path: Path
    console_output: str
```

**Algorithm**:

```
PROCEDURE snapshot_tree(directory) -> dict[str, str]
  // Walk directory recursively; return {relative_path: sha256_hex} for every file.
  // Used to verify the original tree is byte-identical before and after the run.
END PROCEDURE

PROCEDURE run_selfcheck(benchmark_dir, runs_dir)
  // Step 1: snapshot the ORIGINAL benchmark/ tree before any copy or subprocess.
  pre_snapshot ← snapshot_tree(benchmark_dir)

  tmp ← tempfile.mkdtemp()
  TRY
    shutil.copytree(benchmark_dir, tmp / "benchmark")
    result ← subprocess.run(
        [sys.executable, "tools/validate_ngspice.py", "--kit", tmp / "benchmark"],
        capture_output=True, timeout=600)

    timestamp ← datetime.now().isoformat()
    out_dir ← runs_dir / "selfcheck" / timestamp
    out_dir.mkdir(parents=True)
    WRITE result.stdout + result.stderr → out_dir / "console.log"
    // The validator writes new files inside tmp/benchmark/runs/ — that is expected
    // and does not affect benchmark_dir. Copy the report to our output dir only.
    IF (tmp / "benchmark/runs/ngspice_validation.md").exists():
      COPY → out_dir / "ngspice_validation.md"

    sha256 ← sha256_file(benchmark_dir / "ground_truth/answer_key.json")
    WRITE {"answer_key_sha256": sha256, "passed": result.returncode == 0} → out_dir / "manifest.json"

    // Step 2: re-snapshot the ORIGINAL benchmark_dir after the subprocess returns.
    post_snapshot ← snapshot_tree(benchmark_dir)
    // Step 3: compare original tree to itself — pre vs post must be identical.
    //   Do NOT compare original to the temp copy: the temp copy acquired new
    //   validator-generated files, so that comparison always shows differences.
    //   filecmp.dircmp is also insufficient: it does not recursively compare
    //   file bytes without additional traversal.
    IF pre_snapshot != post_snapshot THEN
      RAISE AssertionError("benchmark/ was modified during selfcheck",
                           diff(pre_snapshot, post_snapshot))

    RETURN SelfcheckResult(passed=(result.returncode == 0), answer_key_sha256=sha256, ...)
  FINALLY
    shutil.rmtree(tmp)
END PROCEDURE
```

> **Why not `filecmp.dircmp`**: the temp copy acquires new report files from the validator, so comparing the original to the copy always shows differences. The correct check snapshots SHA-256 hashes of every file in the original `benchmark/` before the copy, then re-hashes after the subprocess, and asserts the two snapshots are equal. `filecmp.dircmp` does not recursively compare file bytes without additional traversal, so it is not used here.

### config/loader.py

**Purpose**: Loads, validates and fingerprints provider configs.

```python
@dataclass
class ProviderConfig:
    provider: str
    model_id: str
    api_version: str
    sdk: str
    sdk_version: str
    sampling: dict[str, Any]
    thinking: dict[str, Any]
    coarse_rounding_rule_version: str
    unitless_volts_ok: bool

def load_config(config_path: Path) -> ProviderConfig: ...
def config_sha256(config: ProviderConfig) -> str: ...
```

**Responsibilities**:
- Validate all required fields are present
- Reject configs with `api_version == "TBD"` in production mode
- Compute SHA-256 over canonical JSON serialisation for ledger keying

### models/base.py

**Purpose**: Abstract interface that all model clients implement.

```python
from abc import ABC, abstractmethod

@dataclass
class RecognitionRequest:
    photo_bytes: bytes
    prompt_text: str
    schema: dict[str, Any]

@dataclass
class RecognitionResponse:
    raw_json: dict[str, Any]
    model_id_sent: str
    model_version_reported: str
    api_version: str
    sdk_version: str
    sampling_settings: dict[str, Any]
    thinking_settings: dict[str, Any]
    call_time_s: float
    prompt_tokens: int
    completion_tokens: int
    cost_usd: float | None

class ModelClient(ABC):
    @abstractmethod
    def recognise(self, request: RecognitionRequest) -> RecognitionResponse: ...
```

**Input isolation rule**: this module imports nothing from `labels/`, `circuit/matcher.py`, or `circuit/netlist.py`. Enforced by `test_isolation.py`.

### models/gemini.py

```python
class GeminiClient(ModelClient):
    def __init__(self, config: ProviderConfig) -> None: ...
    def recognise(self, request: RecognitionRequest) -> RecognitionResponse: ...
```

- Uses `google-genai` SDK
- Applies EXIF rotation to `photo_bytes` before sending (using `Pillow`)
- Temperature fixed at 1.0 (Google recommendation for Gemini 3)
- Thinking level from config
- If provider rejects any configured setting → raises `ProviderSettingRejectedError` (never silently drops)
- Records model version from reply metadata

### models/claude.py

```python
class ClaudeClient(ModelClient):
    def __init__(self, config: ProviderConfig) -> None: ...
    def recognise(self, request: RecognitionRequest) -> RecognitionResponse: ...
```

- Uses `anthropic` SDK
- Temperature 0 (after API version confirmation)
- Thinking off
- Same EXIF rotation and error-on-rejected-setting pattern as GeminiClient

### models/fake.py

```python
class FakeClient(ModelClient):
    def __init__(self, predictions: dict[str, dict]) -> None: ...
    def recognise(self, request: RecognitionRequest) -> RecognitionResponse: ...
```

- Returns pre-baked schema v2 responses keyed by photo_id embedded in the request
- Zero network calls; used in all tests

### circuit/model.py

**Purpose**: Typed dataclasses for circuit representation.

```python
from dataclasses import dataclass, field
from typing import Literal

ElementType = Literal["resistor", "capacitor", "voltage_source"]
Waveform = Literal["dc", "step", "square", "unknown"]

@dataclass
class Element:
    name: str
    type: ElementType
    value: float          # SI units (ohm, farad, volt)
    value_as_written: str
    unit: Literal["ohm", "farad", "volt"]
    node_1: str
    node_2: str
    waveform: Waveform | None
    confidence: float

@dataclass
class Circuit:
    elements: list[Element]
    nodes: list[str]
    ground_node: str
    uncertain: list[str]

@dataclass
class Answer:
    text_as_written: str
    quantity: str         # e.g. "V(B)", "I(R3)", "V(B)@5ms"
    value: float
    unit: str
    box: tuple[float, float, float, float]  # [x0,y0,x1,y1] normalised
    confidence: float
    question_id: str | None
```

### circuit/parser.py

**Purpose**: Converts recognition schema v2 JSON to Circuit; handles prefix conversion.

```python
# SPICE suffix semantics (all element types):
#   Meg / meg  → 10⁶  (megaohm on resistors; mega on any element)
#   k / K      → 10³
#   m / M      → 10⁻³  (milli — ngspice never treats M as mega)
#   u / µ      → 10⁻⁶
#   n          → 10⁻⁹
# Human-written ambiguity: a handwritten 'M' beside a resistor value is likely
# intended as mega by the student, but ngspice interprets it as milli.
# parse_value MUST NOT silently reinterpret it. It raises AmbiguousPrefixError
# (a subclass of ValueError) so the caller can flag the answer as
# Needs confirmation with the hint "Written 'M' interpreted as milli by
# ngspice — did you mean Meg?".

PREFIX_MAP = {
    "Meg": 1e6, "meg": 1e6,  # unambiguous mega — safe for netlist output
    "k": 1e3,  "K": 1e3,
    "m": 1e-3, "M": 1e-3,    # milli in ngspice — M is NOT mega
    "u": 1e-6, "µ": 1e-6,
    "n": 1e-9,
}

class AmbiguousPrefixError(ValueError):
    """Raised when a written prefix is unambiguous in human writing but
    would be misinterpreted by ngspice (e.g. bare 'M' beside a resistor)."""
    ...

def parse_value(text: str, element_type: ElementType) -> float:
    """Convert written value with SI prefix to SI float.
    Raises AmbiguousPrefixError for bare 'M' or 'm' on a resistor where
    the student almost certainly meant mega."""
    ...

def parse_recognition(raw: dict) -> tuple[Circuit, list[Answer]]:
    """Validate against recognition_schema.json v2; convert to Circuit + Answer list."""
    ...
```

**Prefix rules**:
- In ngspice, `M` and `m` both mean milli (10⁻³) for all element types. `Meg` or `meg` means mega (10⁶). There is no per-element-type override.
- `parse_value` applies `PREFIX_MAP` uniformly across all element types.
- If the recognised text uses a bare `M` on a resistor value where the student almost certainly meant mega (e.g. `1M` for 1 MΩ), `parse_value` raises `AmbiguousPrefixError`. The caller records Needs confirmation for every verdict on that photo and adds the hint: "Written 'M' interpreted as milli by ngspice — did you mean Meg?".
- Accept both `u` and `µ` for micro.
- `format_value` (used in round-trip tests and netlist output) always writes `Meg` for values ≥ 10⁶ Ω; never writes bare `M`.

### circuit/netlist.py

**Purpose**: Generates a fresh, deterministic SPICE netlist from a Circuit.

```python
def to_netlist(circuit: Circuit, analysis: Literal["dc", "transient"],
               questions: list[Question] | None = None,
               tran_step: str = "1us", tran_stop: str = "10ms") -> str:
    """
    Returns a complete SPICE netlist string with a fresh .control block.
    Never references or copies the frozen truth netlists.
    """
    ...
```

**Rules**:
- Megaohm formatted as `Meg` (never `M`)
- DC operating point: `.control\nop\nprint all\n.endc`
- Transient: `.control\ntran <step> <stop>\n` + `.meas` statements for each question timestamp + `print all\n.endc`
- Element ordering: deterministic (sorted by name)
- Never includes comments referencing ground truth

### circuit/matcher.py

**Purpose**: Typed-graph isomorphism and minimum-edit-count search.

```python
def typed_match(predicted: Circuit, truth: Circuit) -> dict[str, str] | None:
    """
    Returns node mapping {predicted_node → truth_node} if a typed match exists,
    otherwise None. Uses networkx VF2 (MultiGraphMatcher for nx.MultiGraph).
    Called in the Score phase only — never during simulate-and-grade.
    """
    ...

@dataclass
class EditCountResult:
    count: int | None      # None means "not computed" (timeout)
    timed_out: bool
    photo_id: str

def edit_count(predicted: Circuit, truth: Circuit,
               timeout_s: float = 5.0) -> EditCountResult:
    """
    Exact minimum edit count. Runs in a ProcessPoolExecutor worker.
    Returns "not computed" on timeout; never estimates.
    """
    ...
```

**Graph construction**:

```
PROCEDURE build_graph(circuit)
  G ← nx.MultiGraph()  // undirected multigraph; supports parallel edges
                        // (e.g. two resistors between the same pair of nodes)
  FOR node IN circuit.nodes:
    G.add_node(node, is_ground=(node == circuit.ground_node))
  FOR element IN circuit.elements:
    IF element.type == "voltage_source":
      polarity ← +1 if element.node_1 is node_plus else -1
    ELSE:
      polarity ← None
    G.add_edge(element.node_1, element.node_2,
               element_type=element.type,
               polarity=polarity,
               value=element.value,
               name=element.name)
  RETURN G
END PROCEDURE
```

**Why MultiGraph and MultiGraphMatcher**: a circuit may contain two or more elements (e.g. two resistors) connected between the same pair of nodes. `nx.Graph` collapses parallel edges; `nx.MultiGraph` preserves them. `networkx.algorithms.isomorphism.MultiGraphMatcher` is the correct VF2 implementation for `nx.MultiGraph`; `GraphMatcher` handles only `nx.Graph` and must not be used here.

**Edit count definition**: over all bijections between predicted nodes and truth nodes (ground fixed to ground), for each mapping compute added elements + removed elements + moved terminals + wrong values (>0.5%) + flipped polarity (1 edit per source). Take the minimum.

**Timeout enforcement**: use `multiprocessing.Process` directly — not `ProcessPoolExecutor`. `ProcessPoolExecutor.__exit__` calls `shutdown(wait=True)`, which blocks indefinitely if the worker never exits, leaking the process. The correct pattern:

```
PROCEDURE edit_count(predicted, truth, timeout_s=5.0)
  result_queue ← multiprocessing.Queue()
  worker ← multiprocessing.Process(
      target=_edit_count_worker,
      args=(predicted, truth, result_queue))
  worker.start()
  worker.join(timeout=timeout_s)       // blocks at most timeout_s seconds
  IF worker.is_alive():
    worker.terminate()
    worker.join(timeout=2.0)           // wait for clean exit
    IF worker.is_alive():
      worker.kill()                    // SIGKILL if still alive
      worker.join()
    RETURN EditCountResult(count=None, timed_out=True)
  RETURN result_queue.get_nowait()     // worker finished within the limit
END PROCEDURE
```

`_edit_count_worker` puts its result into the queue before returning; the main process reads it only after a successful `join`. No `future.result(timeout=...)` is used. This guarantees the worker is terminated before `edit_count` returns and no leaked workers survive.

### circuit/ngspice.py

**Purpose**: Subprocess wrapper for ngspice batch mode.

```python
class NgspiceError(Exception):
    def __init__(self, message: str, raw_output: str) -> None: ...

def run_ngspice(netlist_path: Path, ngspice_exe: str = "ngspice",
                timeout_s: float = 60.0) -> dict[str, float]:
    """
    Runs ngspice -b <netlist_path>. Returns dict of parsed name→value pairs.
    Raises NgspiceError on non-zero exit, timeout, or missing executable.
    """
    ...
```

**Parsing**: same regex as `validate_ngspice.py` — every `name = number` line from stdout+stderr:

```python
LINE = re.compile(r"^\s*([A-Za-z0-9_#()\[\]@.:]+)\s*=\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)")
```

After parsing: strip `v(...)` wrapper; lowercase keys.

### grader/rules.py

**Purpose**: Implements all 13 verdict rules in order.

```python
Verdict = Literal["Correct", "Incorrect", "Needs confirmation"]

@dataclass
class VerdictResult:
    verdict: Verdict
    rule_applied: str
    hint: str | None

def grade_answer(
    written_value: float,
    written_unit: str,
    true_value_si: float,
    true_unit: str,
    quantity: str,
    direction_arrow: DirectionArrow | None,
    circuit_ok: bool,
    confidence: float,
    confidence_threshold: float,
    unitless_volts_ok: bool,
    coarse_rounding_rule_version: str,
) -> VerdictResult: ...
```

**Rules applied in order**:

1. Circuit sanity check: no ground, floating node, shorted source → Needs confirmation (`circuit_ok=False`)
2. Confidence below threshold → Needs confirmation
3. Tolerance: `|written_si − true_si| <= max(0.02 × |true_si|, unit_floor)` where `unit_floor` is 0.01 V, 0.00001 A (0.01 mA), 5×10⁻⁸ A (0.05 µA), 0.0001 s (0.1 ms)
4. Near-zero true value: use unit floor, not 2%
5. Very coarse rounding (rule version `"v1"`): written equals `round_to_1_sig_fig(true)` AND `|written − true| > 0.02 × |true|` → Needs confirmation
6. No unit on a voltage: Correct only if `unitless_volts_ok=True`; else Needs confirmation
7. No unit on current or time → Needs confirmation
8. Sign differs, arrow read confidently → Incorrect; sign differs, no arrow → Needs confirmation
9. 1000× off same dimension → Needs confirmation, hint "check mA vs µA"
10. Wrong dimension → Needs confirmation
11. Two values or unreadable digit → Needs confirmation
12. Missing node/part reference → Needs confirmation
13. Any remaining undecided case → Needs confirmation

### grader/answers.py

**Purpose**: Called in the **Score phase** (after all per-photo verdict files are durable on disk) to map recognised answer objects to truth question entries. This function is **not** called during simulate-and-grade.

```python
def match_answers(
    model_answers: list[Answer],
    questions: list[Question],
    node_mapping: dict[str, str] | None,
) -> list[MatchedAnswer]: ...
```

**When called**: only after all `runs/<run_id>/verdicts/<photo_id>.json` files are written and flushed. The `questions` list comes from `labels/truth.py` and must not be loaded before that point.

**Matching order**:
1. By written label matching the quantity string directly (e.g. `V(B)` == `V(B)`)
2. If node names differ, apply `node_mapping` (from the typed match in the Score phase) to translate model node names to truth node names, then match
3. If neither resolves → answer counted as `"not read"`

**What the grade phase does instead**: during simulate-and-grade, `grader/rules.py` grades each recognised answer against the simulated value of the quantity named in that recognised answer (e.g. if the model wrote "V(n1) = 3.2 V", the simulator is queried for V(n1) on the predicted circuit). No truth circuit, no truth questions, and no `expected_verdict` are consulted at this stage. The resulting provisional verdict (Correct / Incorrect / Needs confirmation relative to the predicted-circuit simulation) is written to disk. The Score phase then re-evaluates these verdicts in the context of the truth answer key.

### grader/location.py

**Purpose**: Box-containment check for answer location metric.

```python
def is_located(predicted_box: tuple[float, float, float, float],
               truth_box: tuple[float, float, float, float]) -> bool:
    """
    True if the centre of truth_box falls strictly inside predicted_box.
    All coordinates normalised [0,1] after EXIF rotation.
    """
    cx = (truth_box[0] + truth_box[2]) / 2
    cy = (truth_box[1] + truth_box[3]) / 2
    return (predicted_box[0] < cx < predicted_box[2] and
            predicted_box[1] < cy < predicted_box[3])
```

### scorer/metrics.py

**Purpose**: Computes all benchmark metrics with Wilson 95% confidence intervals.

```python
@dataclass
class WilsonInterval:
    lower: float
    upper: float

def wilson_95(successes: int, n: int) -> WilsonInterval:
    """
    95% Wilson score interval. Edge cases: n=0 → [0,1]; p=0 or p=1 handled without NaN.
    z = 1.96
    """
    ...

@dataclass
class BenchmarkMetrics:
    exact_circuit: tuple[int, int]           # (successes, n)
    correction_effort: dict[int, int]        # edit_count → photo count
    values_correct: tuple[int, int]
    answers_read: tuple[int, int]
    answer_location: tuple[int, int] | None  # None if annotations missing
    confident_wrong_verdicts: list[str]      # photo_ids
    dev_consistency: dict[str, float] | None # photo_id → fraction of runs agreeing

def compute_metrics(
    photo_results: list[PhotoResult],
    has_annotations: bool,
    dev_runs: list[list[PhotoResult]] | None = None,
) -> BenchmarkMetrics: ...
```

**Wilson formula** (z=1.96, n>0):
```
p̂ = successes / n
centre = (p̂ + z²/2n) / (1 + z²/n)
margin = z × sqrt(p̂(1-p̂)/n + z²/4n²) / (1 + z²/n)
lower = max(0, centre - margin)
upper = min(1, centre + margin)
```

### scorer/ledger.py

**Purpose**: Append-only test-run registry.

```python
@dataclass
class LedgerEntry:
    run_id: str
    config_hash: str
    split: str
    timestamp: str
    model_id: str

def read_ledger(ledger_path: Path) -> list[LedgerEntry]: ...
def append_ledger(ledger_path: Path, entry: LedgerEntry) -> None: ...
def has_test_run(ledger_path: Path, config_hash: str) -> bool: ...
```

**Write protocol**: write to `ledger_path.with_suffix(".tmp")`, then `os.replace()` (atomic). Acquire an exclusive lock using `fcntl.flock(fd, fcntl.LOCK_EX)` on the ledger file before read-modify-write, then release with `fcntl.LOCK_UN`. `fcntl` is part of the Python standard library on Linux (this host); no third-party package is required. The lock is held only for the duration of the read-modify-write; the atomic rename (`os.replace`) ensures the file is never partially written.

### report/writer.py

**Purpose**: Writes `results.csv` and `report.md`.

```python
def write_results_csv(photo_results: list[PhotoResult], output_path: Path) -> None: ...
def write_report_md(
    metrics: BenchmarkMetrics,
    manifest_thresholds: dict,
    model_configs: list[ProviderConfig],
    run_meta: RunMeta,
    output_path: Path,
) -> None: ...
```

**results.csv columns**: `photo_id, circuit, split, drafter, exact_circuit, edit_count, values_correct, answers_read, answer_location, verdict_[Q1..Qn], model_version_reported, call_time_s, prompt_tokens, completion_tokens`

**report.md sections**:
1. Run metadata (model IDs, versions, sampling, thinking settings, prompt SHA-256, timestamp)
2. Threshold table: each metric with measured value, 95% Wilson interval, PASS/FAIL
3. Confident wrong verdicts (blocking defects list)
4. Per-photo failures: photo_id, diff of predicted vs truth circuit, edit count
5. Dev consistency table (if dev split)

## Data Models

### PhotoResult (internal)

```python
@dataclass
class PhotoResult:
    photo_id: str
    circuit_id: str
    split: str
    exact_circuit: bool
    edit_count: int | None          # None = timed out
    values_correct: bool
    answers_read: int
    answers_total: int
    answer_location_hits: int | None
    answer_location_total: int | None
    verdicts: list[VerdictResult]
    model_response: RecognitionResponse
    verdict_file_path: Path
```

### annotations/answer_boxes.json schema

```json
{
  "<photo_id>": [
    { "question_id": "<string>", "box": [x0, y0, x1, y1] }
  ]
}
```

Coordinates normalised [0,1] after EXIF rotation; x0 ≤ x1, y0 ≤ y1. Validated against manifest and answer_key on load. Never sent to any model.

### Provider config JSON (tools/benchmark/configs/)

```json
{
  "provider": "gemini",
  "model_id": "gemini-3.6-flash",
  "api_version": "TBD",
  "sdk": "google-genai",
  "sdk_version": "TBD",
  "sampling": { "temperature": 1.0, "note": "..." },
  "thinking": { "level": "default", "note": "..." },
  "coarse_rounding_rule_version": "v1",
  "unitless_volts_ok": false
}
```

### runs/ directory layout

```
runs/
  selfcheck/<timestamp>/
    console.log
    ngspice_validation.md
    manifest.json           # {answer_key_sha256, passed}
  <run_id>/
    raw/
      <photo_id>.json       # raw model response
    verdicts/
      <photo_id>.json       # verdicts written before labels read
    results.csv
    report.md
  test_ledger.json
  phone_check.md
```

## Error Handling

### ProviderSettingRejectedError

**Condition**: Provider API returns a 400/422 indicating a sampling or thinking setting is not accepted.
**Response**: Raise `ProviderSettingRejectedError` with the setting name and value. CLI prints it and exits non-zero.
**Recovery**: Developer updates the config and re-runs; never silently dropped.

### NgspiceError

**Condition**: ngspice returns non-zero, times out, or is not found.
**Response**: Photo verdict recorded as Needs confirmation for all answers. Error logged to run log.
**Recovery**: The harness continues with the next photo; the report lists the failure.

### Schema validation failure (recognition response)

**Condition**: Model response does not validate against `recognition_schema.json` v2.
**Response**: Retry once. If second attempt also fails, record recognition failure for the photo.
**Recovery**: Photo is included in report as "recognition failed"; does not block other photos.

### Selfcheck failure

**Condition**: `validate_ngspice.py` exits non-zero.
**Response**: Print the failing circuit, question and both values. Exit non-zero. Write report to `runs/selfcheck/<timestamp>/`.
**Recovery**: `bench` refuses to start until selfcheck passes for the current answer-key hash.

### Timeout in edit-count search

**Condition**: Exhaustive node-bijection search exceeds 5 s wall-clock.
**Response**: Record `"not computed"` for that photo; list it in report.
**Recovery**: Never estimate; never block other photos.

## Testing Strategy

### Unit Testing Approach

Each module has a corresponding test file. Tests use `pytest` with fixtures. All tests that exercise the pipeline use the `FakeClient` — no paid API calls in any test.

### Property-Based Testing Approach

**Property Test Library**: `hypothesis`

Key properties tested:

**circuit/parser.py** (`test_parser.py`):
- Prefix round-trip: `parse_value(format_value(x, unit), type) ≈ x` for all SI values
- All supported prefixes parse correctly without NaN or overflow
- 1000× ambiguity (mA vs µA) is flagged, not silently converted
- Ambiguous-prefix test: `parse_value("1M", ElementType.resistor)` raises `AmbiguousPrefixError`; `parse_value("1Meg", ElementType.resistor)` returns 1e6; `parse_value("1m", ElementType.capacitor)` returns 1e-3

**circuit/matcher.py** (`test_matcher.py`):
- Rename-invariant: relabelling nodes in predicted circuit does not change typed-match result
- Edit count is 0 for identical circuits (up to node renaming)
- Edit count is symmetric: `edit_count(A, B) == edit_count(B, A)`
- Applying k random edits to a circuit gives edit count ≤ k

**grader/rules.py** (`test_grader.py`):
- Tolerance is symmetric around the true value
- Converting both values to another prefix of the same unit never changes the verdict
- Any circuit without `confirmedAt` (circuit_ok=False) produces no Correct or Incorrect verdict
- Increasing `|written − true|` never turns Incorrect into Correct

### Example and Edge-Case Tests

**test_matcher.py**:
- T03 reversed polarity: typed match fails (not a typed match); edit count = 1
- T07 reversed polarity: same
- T04 µA vs mA value error: edit count = 1 (wrong value)
- T02 sign with arrow vs without: sign-with-arrow → Incorrect; sign-without-arrow → Needs confirmation
- Two resistors in parallel between the same two nodes: `typed_match` finds a match; `MultiGraphMatcher` correctly handles the two parallel edges with matching source orientation; edit count = 0 when both resistors have the same value

**test_grader.py** (req 8.3):
- Unitless voltage with `unitless_volts_ok=True` → Correct (within tolerance)
- Unitless voltage with `unitless_volts_ok=False` → Needs confirmation
- Unitless current → Needs confirmation
- Coarse rounding at zero (true=0): unit floor applies, coarse rule does not
- Coarse rounding below unit floor: floor rule applies
- Negative values: magnitude comparison for coarse rounding
- Sig-fig boundaries: 0.95 → rounds to 1 (not 0.9); 9.5 → rounds to 10 (not 9) [Python `round()` uses banker's rounding — test both]
- 1000× off same dimension → Needs confirmation + hint "check mA vs µA"
- Wrong dimension (current unit on voltage) → Needs confirmation

**test_ngspice.py**:
- Run all 15 truth netlists (D01–D05, T01–T10) through the ngspice wrapper
- Every value must match the 42 reference answers in `answer_key.json` within 0.1%

**test_selfcheck.py**:
- After `run_selfcheck()` completes, `benchmark/` is byte-identical to its pre-run state

**test_isolation.py**:
- Walk AST imports of every `.py` file under `models/` AND under `grader/`
- Assert no file under `models/` imports `labels/`, `circuit/matcher`, or `circuit/netlist`
- Assert no file under `grader/` imports `labels/truth` or `labels/annotations` (the grader operates solely on model outputs and simulated values; truth is loaded only by `scorer/metrics.py` after all verdicts are on disk)

**test_e2e.py**:
- Build perfect, one-edit, and two-edit synthetic predictions from truth
- Run full pipeline with FakeClient
- Assert all metrics compute correctly
- Assert verdict files exist under `runs/<run_id>/verdicts/` before scorer reads `expected_verdict`
- Assert no file inside `benchmark/` is written or deleted

### Integration Testing Approach

`test_e2e.py` exercises the full pipeline path from raw response through to `results.csv` and `report.md` using the fake provider and synthetic predictions derived from the truth circuit, requiring no live API access or real photos.

## Performance Considerations

- Edit-count search runs in an isolated `multiprocessing.Process` worker with a 5 s wall-clock limit enforced via `join(timeout=5)` + `terminate()`/`kill()`. This guarantees the worker is terminated before `edit_count` returns and prevents a hung worker from blocking the run.
- ngspice simulations are capped at 60 s per call.
- Dev runs default to 3 per model; sequential per photo, parallelisable across photos in a future optimisation.
- Wilson interval computation is O(1) per metric.

## Security Considerations

- API keys are read from environment variables; never written to any output file or ledger entry.
- The test-ledger (`runs/test_ledger.json`) is committed to git; it must never contain secrets or photo bytes.
- Photos are sent only to the named provider. The harness does not store photos.
- `benchmark/` is read-only from the harness's perspective; any write attempt is a bug caught by `test_selfcheck.py`.
- `annotations/answer_boxes.json` is never included in any model request payload. `test_isolation.py` enforces that `models/` cannot import `labels/`.

## Dependencies

| Package | Purpose | Version |
|---|---|---|
| `networkx` | VF2 isomorphism for graph matching | ≥3.0 |
| `hypothesis` | Property-based testing | ≥6.0 |
| `pytest` | Test runner | ≥7.0 |
| `fcntl` (stdlib) | Exclusive file lock for ledger writes | Linux stdlib — no install |
| `google-genai` | Gemini API client | TBD — pin after Python 3.14 compat check |
| `anthropic` | Claude API client | TBD — pin after Python 3.14 compat check |
| `Pillow` | EXIF rotation of photos before sending | ≥10.0 |
| `jsonschema` | Validate model responses against recognition_schema.json | ≥4.0 |

Python 3.12 or newer required (developed on 3.14.4). No `rustworkx`.

> **Platform note**: `fcntl` is Linux/macOS only. This tool runs on the Linux host specified in the project. If portability to Windows is ever needed, replace `fcntl.flock` with a third-party `filelock` or `msvcrt`-based lock at that time.

## Correctness Properties

These properties must hold for the harness to be trusted. Each maps to at least one property-based or example test.

### Property 1: Isolation

For all runs, no file under `benchmark/` is written, moved, or deleted. `test_selfcheck.py` verifies byte-identity before and after any harness execution.

**Validates: Requirements 1.2, 2.1**

### Property 2: Verdict ordering

For all photos, verdict files exist under `runs/<run_id>/verdicts/` before the scorer reads `expected_verdict` from the answer key. Enforced structurally: the scorer phase runs only after the simulate-and-grade phase completes.

**Validates: Requirements 2.4, 5.7**

### Property 3: No confident wrong verdicts without confirmation

For all circuits where `circuit_ok=False`, every answer verdict is Needs confirmation — never Correct or Incorrect.

**Validates: Requirements 5.6, 5.7**

### Property 4: Tolerance symmetry

For all (written, true) pairs, `grade(written, true) == grade(2×true - written, true)` when both are within tolerance. A verdict of Correct on one side does not imply Correct on the other outside the tolerance band.

**Validates: Requirements 5.3, 8.1**

### Property 5: Prefix round-trip

For all SI values v and all supported prefixes, `parse_value(format_value(v)) ≈ v` within floating-point precision.

**Validates: Requirements 5.3, 8.1**

### Property 6: Rename-invariant typed match

For all circuits C1, C2 and any bijective node renaming f applied to C1, `typed_match(C1, C2)` and `typed_match(f(C1), C2)` agree on whether a match exists.

**Validates: Requirements 5.1, 8.1**

### Property 7: Edit-count symmetry

For all circuit pairs (A, B), `edit_count(A, B) == edit_count(B, A)`.

**Validates: Requirements 5.2, 8.1**

### Property 8: Edit-count k-edit bound

For any circuit C and any sequence of k well-formed edits producing C', `edit_count(C, C') <= k`.

**Validates: Requirements 5.2, 8.1**

### Property 9: Edit-count identity

For any circuit C, `edit_count(C, C) == 0` (up to node renaming).

**Validates: Requirements 5.2, 8.1**

### Property 10: Wilson edge-case safety

`wilson_95(0, 0)` returns `[0, 1]`; `wilson_95(n, n)` and `wilson_95(0, n)` return valid intervals without NaN or values outside [0, 1].

**Validates: Requirements 5.8**

### Property 11: Increasing error never improves verdict

For any answer where the initial verdict is Incorrect, increasing `|written − true|` does not produce a verdict of Correct.

**Validates: Requirements 5.3, 8.1**

### Property 12: Coarse-rounding rule is version-locked

The string `"v1"` must appear in the frozen config. Changing it requires a new config hash and blocks re-running the test split.

**Validates: Requirements 4.1, 5.6**

### Property 13: Ledger append-only

After any harness run, all entries previously in `test_ledger.json` are still present and unchanged; only new entries are appended.

**Validates: Requirements 4.1, 4.2**

### Property 14: Test-split deduplication

For any config hash H, `bench --split test` with config hash H succeeds at most once; subsequent attempts are rejected.

**Validates: Requirements 4.1**
