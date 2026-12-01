// Unit tests for computeProgress (Kiro-generated).
// Run with: cd prototype && tsx --test src/progress.test.ts
// or via: npm run test:progress (see package.json)
import { test } from "node:test";
import assert from "node:assert/strict";
import { computeProgress, type ProgressInput, type StepInfo, type StepStatus, type CheckMark } from "./progress.ts";
import type { Verdict } from "../../core/src/index.ts";

// ---- helpers ----------------------------------------------------------------

function status(steps: StepInfo[]): StepStatus[] {
  return steps.map((s) => s.status);
}
function labels(steps: StepInfo[]): string[] {
  return steps.map((s) => s.label);
}

const CORRECT: Verdict = { kind: "correct", given: 5, reference: 5, relError: 0, engine: "preview", message: "Matches" };
const INCORRECT: Verdict = { kind: "incorrect", given: 1, reference: 5, relError: 0.8, engine: "preview", message: "No" };
const CLOSE: Verdict = { kind: "close", given: 5.3, reference: 5, relError: 0.06, engine: "preview", message: "Close" };
const WITHHELD: Verdict = { kind: "withheld", reasons: [{ code: "UNCONFIRMED_PARTS", message: "unconfirmed" }], engine: "preview" };
const INVALID: Verdict = { kind: "invalid_input", message: "bad" } as Verdict;

function input(overrides: Partial<ProgressInput> = {}): ProgressInput {
  return {
    source: "sample",
    recognizing: false,
    needsCorrection: false,
    verdict: null,
    ...overrides,
  };
}

// ---- label smoke test -------------------------------------------------------

test("labels are always Upload, Recognize, Correct, Simulate, Check", () => {
  const steps = computeProgress(input());
  assert.deepStrictEqual(labels(steps), ["Upload", "Recognize", "Correct", "Simulate", "Check"]);
});

// ---- built-in sample --------------------------------------------------------

test("sample with no flags and no verdict: steps 1–2 skipped, step 4 current", () => {
  const steps = computeProgress(input());
  assert.deepStrictEqual(status(steps), ["skipped", "skipped", "done", "current", "future"]);
});

test("sample with errors/flags: steps 1–2 skipped, step 3 current", () => {
  const steps = computeProgress(input({ needsCorrection: true }));
  assert.deepStrictEqual(status(steps), ["skipped", "skipped", "current", "future", "future"]);
});

test("sample, correct verdict: step 5 is checked", () => {
  const steps = computeProgress(input({ verdict: CORRECT }));
  assert.deepStrictEqual(status(steps), ["skipped", "skipped", "done", "done", "checked"]);
  assert.equal(steps[4].mark, "correct");
});

test("sample, incorrect verdict: step 5 is checked with ✗ mark", () => {
  const steps = computeProgress(input({ verdict: INCORRECT }));
  assert.deepStrictEqual(status(steps), ["skipped", "skipped", "done", "done", "checked"]);
  assert.equal(steps[4].mark, "incorrect");
});

test("sample, close verdict: step 5 is checked with ✗ mark (close is not correct)", () => {
  const steps = computeProgress(input({ verdict: CLOSE }));
  assert.equal(steps[4].status, "checked");
  assert.equal(steps[4].mark, "incorrect");
});

test("sample, withheld verdict: step 5 is checked with ! mark", () => {
  const steps = computeProgress(input({ verdict: WITHHELD }));
  assert.equal(steps[4].status, "checked");
  assert.equal(steps[4].mark, "withheld");
});

test("sample, invalid_input verdict: step 5 is checked with ! mark", () => {
  const steps = computeProgress(input({ verdict: INVALID }));
  assert.equal(steps[4].status, "checked");
  assert.equal(steps[4].mark, "withheld");
});

// R4: when the circuit changes after a check, the verdict is cleared.
// The caller passes verdict: null in that case, so we return step 3 or 4.
test("R4: after circuit changes with flags, return to step 3 (not step 5)", () => {
  const steps = computeProgress(input({ verdict: null, needsCorrection: true }));
  assert.deepStrictEqual(status(steps), ["skipped", "skipped", "current", "future", "future"]);
  assert.equal(steps[4].status, "future");
});

test("R4: after circuit changes with no flags, return to step 4 (not step 5)", () => {
  const steps = computeProgress(input({ verdict: null, needsCorrection: false }));
  assert.deepStrictEqual(status(steps), ["skipped", "skipped", "done", "current", "future"]);
  assert.equal(steps[4].status, "future");
});

// ---- uploaded photo (mock/live) source: steps 1–2 are done not skipped -----

test("mock source, all confirmed, no verdict: steps 1–2 done, step 4 current", () => {
  const steps = computeProgress(input({ source: "mock" }));
  assert.deepStrictEqual(status(steps), ["done", "done", "done", "current", "future"]);
});

test("live source, needs correction: steps 1–2 done, step 3 current", () => {
  const steps = computeProgress(input({ source: "live", needsCorrection: true }));
  assert.deepStrictEqual(status(steps), ["done", "done", "current", "future", "future"]);
});

test("mock source, correct verdict: all 5 done/checked", () => {
  const steps = computeProgress(input({ source: "mock", verdict: CORRECT }));
  assert.deepStrictEqual(status(steps), ["done", "done", "done", "done", "checked"]);
  assert.equal(steps[4].mark, "correct");
});

// ---- recognition running ----------------------------------------------------

test("while recognizing, step 2 is current, step 1 done (mock source)", () => {
  const steps = computeProgress(input({ source: "mock", recognizing: true }));
  assert.deepStrictEqual(status(steps), ["done", "current", "future", "future", "future"]);
});

test("while recognizing with sample source, step 1 is skipped, step 2 current", () => {
  // source is 'sample' at the start of a live recognition before the result arrives
  const steps = computeProgress(input({ source: "sample", recognizing: true }));
  assert.deepStrictEqual(status(steps), ["skipped", "current", "future", "future", "future"]);
});

// ---- no mark on non-5 steps -------------------------------------------------

test("mark is undefined on steps 1–4 in all cases", () => {
  for (const v of [null, CORRECT, INCORRECT, WITHHELD]) {
    const steps = computeProgress(input({ verdict: v }));
    for (let i = 0; i < 4; i++) {
      assert.equal(steps[i].mark, undefined, `step ${i + 1} should have no mark (verdict: ${v?.kind ?? "null"})`);
    }
  }
});

// ---- table-driven exhaustive cases ------------------------------------------

type Row = [
  desc: string,
  inp: ProgressInput,
  expectedStatuses: StepStatus[],
  expectedMark?: CheckMark,
];

const TABLE: Row[] = [
  // sample source
  ["sample·no-flags·no-verdict",         input(),                                                           ["skipped","skipped","done","current","future"]],
  ["sample·flags·no-verdict",            input({ needsCorrection: true }),                                 ["skipped","skipped","current","future","future"]],
  ["sample·no-flags·correct",            input({ verdict: CORRECT }),                                      ["skipped","skipped","done","done","checked"],   "correct"],
  ["sample·no-flags·incorrect",          input({ verdict: INCORRECT }),                                    ["skipped","skipped","done","done","checked"],   "incorrect"],
  ["sample·no-flags·close",              input({ verdict: CLOSE }),                                        ["skipped","skipped","done","done","checked"],   "incorrect"],
  ["sample·no-flags·withheld",           input({ verdict: WITHHELD }),                                     ["skipped","skipped","done","done","checked"],   "withheld"],
  ["sample·flags·correct",               input({ needsCorrection: true, verdict: CORRECT }),               ["skipped","skipped","done","done","checked"],   "correct"],
  // mock source
  ["mock·no-flags·no-verdict",           input({ source: "mock" }),                                        ["done","done","done","current","future"]],
  ["mock·flags·no-verdict",             input({ source: "mock", needsCorrection: true }),                 ["done","done","current","future","future"]],
  ["mock·no-flags·correct",             input({ source: "mock", verdict: CORRECT }),                      ["done","done","done","done","checked"],          "correct"],
  ["mock·no-flags·incorrect",           input({ source: "mock", verdict: INCORRECT }),                    ["done","done","done","done","checked"],          "incorrect"],
  ["mock·no-flags·withheld",            input({ source: "mock", verdict: WITHHELD }),                     ["done","done","done","done","checked"],          "withheld"],
  // live source
  ["live·no-flags·no-verdict",           input({ source: "live" }),                                        ["done","done","done","current","future"]],
  ["live·flags·withheld",               input({ source: "live", needsCorrection: true, verdict: WITHHELD }), ["done","done","done","done","checked"],       "withheld"],
  // recognizing
  ["mock·recognizing",                  input({ source: "mock", recognizing: true }),                     ["done","current","future","future","future"]],
  ["sample·recognizing",                input({ source: "sample", recognizing: true }),                   ["skipped","current","future","future","future"]],
];

for (const [desc, inp, expected, expectedMark] of TABLE) {
  test(`table: ${desc}`, () => {
    const steps = computeProgress(inp);
    assert.deepStrictEqual(status(steps), expected, `statuses mismatch for ${desc}`);
    if (expectedMark !== undefined) {
      assert.equal(steps[4].mark, expectedMark, `mark mismatch for ${desc}`);
    } else if (expected[4] !== "checked") {
      assert.equal(steps[4].mark, undefined, `unexpected mark for ${desc}`);
    }
  });
}
