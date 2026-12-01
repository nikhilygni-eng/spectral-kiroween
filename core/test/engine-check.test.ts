// Authored by Claude (V6). Engine-agreement gate: a disagreement or a failed native run must
// withhold the verdict; a check made for other inputs (stale) must never permit or block one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { gradeAnswer, simulationKey, GradeInput, EngineCheck, WithheldCode, Circuit, Analysis } from "../src/index.ts";
import { C, R, V, circuit } from "./helpers.ts";

const div = (r2 = 1e3) => circuit("div", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), R("R2", "out", "0", r2));
const OP: Analysis = { type: "op" };
const base = (over: Partial<GradeInput> = {}): GradeInput => ({ circuit: div(), analysis: OP, measure: { kind: "op-voltage", node: "out" }, unit: "V", answer: "5", ...over });
const codes = (v: ReturnType<typeof gradeAnswer>): WithheldCode[] => (v.kind === "withheld" ? v.reasons.map((r) => r.code) : []);
const check = (c: Circuit, a: Analysis, status: EngineCheck["status"], extra: Partial<EngineCheck> = {}): EngineCheck => ({ key: simulationKey(c, a), status, engine: "ngspice 42", maxRelDiff: status === "agree" ? 2e-7 : 0.08, ...extra });

test("simulationKey: deterministic, and sensitive to every input that changes a result", () => {
  const k = simulationKey(div(), OP);
  assert.equal(k, simulationKey(div(), OP));
  assert.match(k, /^sk1-[0-9a-f]{16}$/);
  const variants: Array<[string, Circuit, Analysis]> = [
    ["value", div(1001), OP],
    ["node", circuit("div", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), R("R2", "out", "x", 1e3)), OP],
    ["kind", circuit("div", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), C("R2", "out", "0", 1e3)), OP],
    ["id", circuit("div", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), R("R3", "out", "0", 1e3)), OP],
    ["source", circuit("div", V("V1", "in", "0", 9), R("R1", "in", "out", 1e3), R("R2", "out", "0", 1e3)), OP],
    ["analysis", div(), { type: "tran", step: 1e-5, stop: 1e-3 }],
    ["extra part", circuit("div", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), R("R2", "out", "0", 1e3), R("R4", "out", "0", 1e6)), OP],
  ];
  const seen = new Set([k]);
  for (const [what, c, a] of variants) { const kk = simulationKey(c, a); assert.ok(!seen.has(kk), `key unchanged after ${what} edit`); seen.add(kk); }
  // transient step and stop both count
  assert.notEqual(simulationKey(div(), { type: "tran", step: 1e-5, stop: 1e-3 }), simulationKey(div(), { type: "tran", step: 2e-5, stop: 1e-3 }));
  assert.notEqual(simulationKey(div(), { type: "tran", step: 1e-5, stop: 1e-3 }), simulationKey(div(), { type: "tran", step: 1e-5, stop: 2e-3 }));
  // waveform parameter order doesn't matter, values do
  const w1 = circuit("w", V("V1", "a", "0", { type: "pulse", v1: 0, v2: 5, td: 0, tr: 1e-6, tf: 1e-6, pw: 1e-3, per: 0 }), R("R1", "a", "0", 1));
  const w2 = circuit("w", V("V1", "a", "0", { per: 0, pw: 1e-3, tf: 1e-6, tr: 1e-6, td: 0, v2: 5, v1: 0, type: "pulse" } as never), R("R1", "a", "0", 1));
  const w3 = circuit("w", V("V1", "a", "0", { type: "pulse", v1: 0, v2: 5, td: 0, tr: 1e-6, tf: 1e-6, pw: 2e-3, per: 0 }), R("R1", "a", "0", 1));
  assert.equal(simulationKey(w1, OP), simulationKey(w2, OP));
  assert.notEqual(simulationKey(w1, OP), simulationKey(w3, OP));
});

test("ENGINE_DISAGREEMENT: a current disagreeing check withholds, even for a 'correct' answer", () => {
  const v = gradeAnswer(base({ engineCheck: check(div(), OP, "disagree") }));
  assert.equal(v.kind, "withheld");
  assert.deepEqual(codes(v), ["ENGINE_DISAGREEMENT"]);
  assert.ok(!("reference" in v), "no reference value leaks when withheld");
  const msg = v.kind === "withheld" ? v.reasons[0].message : "";
  assert.match(msg, /disagree/); assert.match(msg, /ngspice 42/); assert.match(msg, /8\.0%/);
  // holds whether or not agreement is required
  assert.deepEqual(codes(gradeAnswer(base({ engineCheck: check(div(), OP, "disagree"), requireEngineAgreement: true }))), ["ENGINE_DISAGREEMENT"]);
});

test("ENGINE_DISAGREEMENT: a native failure (preview succeeded) withholds", () => {
  const v = gradeAnswer(base({ engineCheck: check(div(), OP, "failed", { detail: "CONVERGENCE", maxRelDiff: null }) }));
  assert.deepEqual(codes(v), ["ENGINE_DISAGREEMENT"]);
  assert.match(v.kind === "withheld" ? v.reasons[0].message : "", /couldn't simulate.*CONVERGENCE/);
});

test("agreeing current check: verdict proceeds and says it was cross-checked", () => {
  for (const [a, kind] of [["5", "correct"], ["5.3", "close"], ["2", "incorrect"]] as const) {
    const v = gradeAnswer(base({ answer: a, engineCheck: check(div(), OP, "agree"), requireEngineAgreement: true }));
    assert.equal(v.kind, kind, a);
    assert.match("message" in v ? v.message : "", /Cross-checked: ngspice 42 agrees\./);
  }
});

test("stale check is ignored: a stale DISAGREE does not block, a stale AGREE does not permit", () => {
  const edited = div(2e3); // user changed R2 after the cross-check
  const staleDisagree = check(div(), OP, "disagree");
  const staleAgree = check(div(), OP, "agree");
  // not required: stale disagreement about another circuit must not withhold this one
  const v1 = gradeAnswer(base({ circuit: edited, answer: "6.667", engineCheck: staleDisagree }));
  assert.equal(v1.kind, "correct");
  assert.doesNotMatch(v1.kind === "correct" ? v1.message : "", /Cross-checked/);
  // required: a stale agreement is not agreement
  assert.deepEqual(codes(gradeAnswer(base({ circuit: edited, answer: "6.667", engineCheck: staleAgree, requireEngineAgreement: true }))), ["ENGINE_CHECK_STALE"]);
  // analysis changed after the check
  assert.deepEqual(codes(gradeAnswer(base({ analysis: { type: "tran", step: 1e-5, stop: 1e-3 }, measure: { kind: "tran-voltage-at", node: "out", t: 5e-4 }, engineCheck: staleAgree, requireEngineAgreement: true }))), ["ENGINE_CHECK_STALE"]);
  // forged/garbage key
  assert.deepEqual(codes(gradeAnswer(base({ engineCheck: { ...staleAgree, key: "sk1-0000000000000000" }, requireEngineAgreement: true }))), ["ENGINE_CHECK_STALE"]);
});

test("ENGINE_CHECK_MISSING when agreement is required and no check was run", () => {
  assert.deepEqual(codes(gradeAnswer(base({ requireEngineAgreement: true }))), ["ENGINE_CHECK_MISSING"]);
  // not required and absent: preview-only grading still works (offline mode)
  assert.equal(gradeAnswer(base()).kind, "correct");
});

test("engine reasons combine with other doubts; all are listed", () => {
  const v = gradeAnswer(base({ engineCheck: check(div(), OP, "disagree"), unconfirmed: ["R2"], recognitionDoubts: ["wire?"] }));
  assert.deepEqual(new Set(codes(v)), new Set(["ENGINE_DISAGREEMENT", "UNCONFIRMED_PARTS", "RECOGNITION_UNCERTAIN"]));
});

test("property: no verdict is ever produced from a disagreeing or failed current check", () => {
  let seed = 0x5eed6; const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  for (let i = 0; i < 300; i++) {
    const r1 = 10 ** (1 + rnd() * 5), r2 = 10 ** (1 + rnd() * 5), vs = 0.1 + rnd() * 20;
    const c = circuit("p", V("V1", "in", "0", vs), R("R1", "in", "out", r1), R("R2", "out", "0", r2));
    const exact = (vs * r2) / (r1 + r2);
    const status = rnd() < 0.5 ? "disagree" : "failed";
    for (const ans of [exact, exact * 1.05, exact * 3]) {
      const v = gradeAnswer({ circuit: c, analysis: OP, measure: { kind: "op-voltage", node: "out" }, unit: "V", answer: String(ans), engineCheck: check(c, OP, status), requireEngineAgreement: rnd() < 0.5 });
      assert.equal(v.kind, "withheld", `seed-run ${i} ${status} ans=${ans}`);
      assert.ok(codes(v).includes("ENGINE_DISAGREEMENT"));
    }
  }
});

// ---- Wheatstone bridge regression tests (Kiro, 2026-11-29) ----
// The concrete scenario from the correction-workflow spec "Try this":
//   R1=1kΩ, R2=2kΩ, R3=5kΩ, R4=1kΩ (or 10kΩ), R5=470Ω, V1=10V DC
//   Question: DC voltage at node a.
//
// These tests verify requirement 9 of answer-grading-safety:
//   "WHEN the circuit changes THE SYSTEM SHALL hide any verdict computed for the old inputs
//    and drop any cross-check result that arrives for them."
//
// The "hiding" is implemented by two independent mechanisms:
//   A. Synchronous clear: setVerdict(null) on every edit path in App.tsx
//   B. Key-based guard:   graded.key === simKey (verdict) and verify.key !== simKey → idle
//
// These unit tests cover mechanism B (the pure-logic layer) for the bridge topology.

const bridge = (r2 = 2e3, r4 = 1e3) =>
  circuit("bridge",
    V("V1", "t", "0", 10),
    R("R1", "t", "a", 1e3),
    R("R2", "a", "0", r2),
    R("R3", "t", "b", 5e3),
    R("R4", "b", "0", r4),
    R("R5", "a", "b", 470),
  );

// Independent nodal analysis reference (matches prototype/demo-bridge.mts).
function bridgeNodeA(r2: number, r4: number): number {
  const r1 = 1e3, r3 = 5e3, r5 = 470, v = 10;
  const g = (r: number) => 1 / r;
  const a11 = g(r1) + g(r2) + g(r5), a12 = -g(r5), a22 = g(r3) + g(r4) + g(r5);
  const rhs1 = v * g(r1), rhs2 = v * g(r3), det = a11 * a22 - a12 * a12;
  return (rhs1 * a22 - a12 * rhs2) / det;
}

const bridgeBase = (over: Partial<GradeInput> = {}): GradeInput => ({
  circuit: bridge(),
  analysis: OP,
  measure: { kind: "op-voltage", node: "a" },
  unit: "V",
  answer: bridgeNodeA(2e3, 1e3).toFixed(4),
  ...over,
});

test("bridge: simulationKey changes when any single resistor value is edited", () => {
  const k0 = simulationKey(bridge(), OP);
  // Each of the five resistors and the source
  const edits: Array<[string, Circuit]> = [
    ["R1", circuit("bridge", V("V1","t","0",10), R("R1","t","a",2e3), R("R2","a","0",2e3), R("R3","t","b",5e3), R("R4","b","0",1e3), R("R5","a","b",470))],
    ["R2→1k", bridge(1e3)],
    ["R3", circuit("bridge", V("V1","t","0",10), R("R1","t","a",1e3), R("R2","a","0",2e3), R("R3","t","b",10e3), R("R4","b","0",1e3), R("R5","a","b",470))],
    ["R4→10k", bridge(2e3, 10e3)],
    ["R5", circuit("bridge", V("V1","t","0",10), R("R1","t","a",1e3), R("R2","a","0",2e3), R("R3","t","b",5e3), R("R4","b","0",1e3), R("R5","a","b",1e3))],
    ["V1 source", circuit("bridge", V("V1","t","0",5), R("R1","t","a",1e3), R("R2","a","0",2e3), R("R3","t","b",5e3), R("R4","b","0",1e3), R("R5","a","b",470))],
  ];
  for (const [what, c] of edits) {
    const k = simulationKey(c, OP);
    assert.notEqual(k, k0, `simulationKey unchanged after editing ${what}`);
  }
});

test("bridge: grade the original circuit, then verify it is stale after editing R2 (key-based guard)", () => {
  // Step 1: grade the original Wheatstone bridge (R2=2kΩ)
  const original = bridge();
  const keyOrig = simulationKey(original, OP);
  const refOrig = bridgeNodeA(2e3, 1e3); // ≈ 4.97 V
  const gradedOrig = gradeAnswer(bridgeBase({ answer: refOrig.toFixed(3) }));
  assert.equal(gradedOrig.kind, "correct", `expected correct for exact answer ${refOrig.toFixed(3)}`);

  // Step 2: user edits R2 from 2kΩ to 1kΩ
  const edited = bridge(1e3);
  const keyEdited = simulationKey(edited, OP);
  assert.notEqual(keyOrig, keyEdited, "simulationKey must change after editing R2");

  // Step 3: the UI stores { key: keyOrig, v: gradedOrig }. The guard
  //   `graded.key === simKey`  evaluates to  keyOrig === keyEdited  → false → null.
  // We simulate this check: if graded for the old key, the grade is hidden for the new circuit.
  assert.notEqual(keyOrig, keyEdited); // this is the condition the UI evaluates

  // Step 4: grade the edited circuit with the NEW correct answer
  const refEdited = bridgeNodeA(1e3, 1e3); // ≈ 5.19 V
  const gradedEdited = gradeAnswer({ ...bridgeBase(), circuit: edited, answer: refEdited.toFixed(3) });
  assert.equal(gradedEdited.kind, "correct", `expected correct for new answer ${refEdited.toFixed(3)} after editing R2`);

  // Step 5: the old correct answer (≈ 4.97 V) is now wrong for the new circuit
  const gradedOldAns = gradeAnswer({ ...bridgeBase(), circuit: edited, answer: refOrig.toFixed(3) });
  assert.equal(gradedOldAns.kind, "incorrect", `old answer ${refOrig.toFixed(3)} should be incorrect for edited circuit`);
});

test("bridge: an agreeing check for the original circuit is stale after editing R2→1k", () => {
  // Check made for the original circuit (R2=2kΩ)
  const original = bridge();
  const staleAgree = check(original, OP, "agree");

  // After editing R2 to 1kΩ, the check key doesn't match the new circuit
  const edited = bridge(1e3);
  const refEdited = bridgeNodeA(1e3, 1e3);

  // Without requireEngineAgreement: stale agree is silently ignored, preview grades
  const v1 = gradeAnswer({ ...bridgeBase(), circuit: edited, answer: refEdited.toFixed(3), engineCheck: staleAgree });
  assert.equal(v1.kind, "correct", "preview grading should work with stale (ignored) check");
  assert.doesNotMatch("message" in v1 ? v1.message : "", /Cross-checked/, "stale check must not add 'Cross-checked' message");

  // With requireEngineAgreement: stale agree must trigger ENGINE_CHECK_STALE
  const v2 = gradeAnswer({ ...bridgeBase(), circuit: edited, answer: refEdited.toFixed(3), engineCheck: staleAgree, requireEngineAgreement: true });
  assert.deepEqual(codes(v2), ["ENGINE_CHECK_STALE"], "stale check must withhold as ENGINE_CHECK_STALE when agreement required");
});

test("bridge: a disagreeing check for the original circuit does NOT block grading the edited circuit", () => {
  // ngspice disagreed on the original circuit — user edited R2 and the disagreement is now stale
  const original = bridge();
  const staleDisagree = check(original, OP, "disagree");
  const edited = bridge(1e3);
  const refEdited = bridgeNodeA(1e3, 1e3);

  // The stale DISAGREE must not carry over and block the new circuit
  const v = gradeAnswer({ ...bridgeBase(), circuit: edited, answer: refEdited.toFixed(3), engineCheck: staleDisagree });
  assert.equal(v.kind, "correct", "stale disagreement from old circuit must not block grading the new one");
  assert.ok(!codes(v).includes("ENGINE_DISAGREEMENT"), "stale ENGINE_DISAGREEMENT must not appear");
});

test("bridge: unconfirmed R4 withholds; grading proceeds with correct key once confirmed", () => {
  // R4 is unconfirmed (confidence 0.58 in the sample). The grade must be withheld.
  const bridgeWithUnconfirmed: GradeInput = { ...bridgeBase(), unconfirmed: ["R4"] };
  const withheld = gradeAnswer(bridgeWithUnconfirmed);
  assert.deepEqual(codes(withheld), ["UNCONFIRMED_PARTS"], "unconfirmed R4 must withhold");

  // After confirming R4=10kΩ (the other alternative), the circuit changes.
  const confirmedWith10k = bridge(2e3, 10e3);
  const keyNew = simulationKey(confirmedWith10k, OP);
  const keyOld = simulationKey(bridge(), OP);
  assert.notEqual(keyNew, keyOld, "confirming R4 at a different value changes the key");

  // Grade the confirmed bridge with the right answer for R4=10kΩ
  const refBalanced = bridgeNodeA(2e3, 10e3); // ≈ 6.67 V (nearly balanced)
  const gradedNew = gradeAnswer({ circuit: confirmedWith10k, analysis: OP, measure: { kind: "op-voltage", node: "a" }, unit: "V", answer: refBalanced.toFixed(3) });
  assert.equal(gradedNew.kind, "correct", `R4=10kΩ: correct answer ${refBalanced.toFixed(3)} must grade as correct`);

  // The original answer (R4=1kΩ) must be wrong for the R4=10kΩ circuit
  const refOld = bridgeNodeA(2e3, 1e3);
  const gradedOldAns = gradeAnswer({ circuit: confirmedWith10k, analysis: OP, measure: { kind: "op-voltage", node: "a" }, unit: "V", answer: refOld.toFixed(3) });
  assert.equal(gradedOldAns.kind, "incorrect", `R4=1kΩ answer ${refOld.toFixed(3)} must be incorrect for R4=10kΩ circuit`);
});

test("bridge: simulationKey is stable across component array mutations (no aliasing)", () => {
  // Verify that creating a new array with the same values gives the same key
  // (guards against accidental mutation of the array reference).
  const c1 = bridge(2e3, 1e3);
  const c2 = bridge(2e3, 1e3);
  assert.equal(simulationKey(c1, OP), simulationKey(c2, OP), "same bridge topology always produces the same key");

  // And that mutating a component value after key computation is not retroactively visible
  const k1 = simulationKey(c1, OP);
  // JSON.stringify inside simulationKey captures the state at call time; this confirms the key is a snapshot
  (c1.components[2] as { value: number }).value = 999; // mutate R2 in c1 after key was computed
  const k2 = simulationKey(c1, OP); // recompute: now 999Ω
  const k3 = simulationKey(c2, OP); // c2 still has 2kΩ
  assert.notEqual(k2, k3, "mutated value must produce a different key on recomputation");
  assert.equal(k1, k3, "pre-mutation key equals same-value key from unmodified copy");
});

test("bridge: editing to the balanced configuration changes the key and the physics", () => {
  // R1=1kΩ, R2=2kΩ, R3=5kΩ, R4=10kΩ → balanced: V(a)=V(b)≈6.67V, I(R5)≈0
  const balanced = bridge(2e3, 10e3);
  const keyBalanced = simulationKey(balanced, OP);
  const keyOrig = simulationKey(bridge(), OP);
  assert.notEqual(keyBalanced, keyOrig, "balance edit must change the key");

  // At balance: v(a) ≈ 6.67 V
  const refBalanced = bridgeNodeA(2e3, 10e3);
  assert.ok(Math.abs(refBalanced - 10 * 2e3 / (1e3 + 2e3)) < 0.01, `v(a) at balance ≈ ${refBalanced.toFixed(4)} V`);
  const gradedBalanced = gradeAnswer({ circuit: balanced, analysis: OP, measure: { kind: "op-voltage", node: "a" }, unit: "V", answer: refBalanced.toFixed(3) });
  assert.equal(gradedBalanced.kind, "correct");
});
