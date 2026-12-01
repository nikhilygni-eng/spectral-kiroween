// Authored by Claude. Verdict-safety tests: every doubt must produce "withheld", never a verdict.
import { test } from "node:test";
import assert from "node:assert/strict";
import { gradeAnswer, parseAnswer, GradeInput, WithheldCode } from "../src/index.ts";
import { C, I, R, V, circuit } from "./helpers.ts";

const div = () => circuit("div", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), R("R2", "out", "0", 1e3));
const base = (over: Partial<GradeInput> = {}): GradeInput => ({ circuit: div(), analysis: { type: "op" }, measure: { kind: "op-voltage", node: "out" }, unit: "V", answer: "5", ...over });
const rc = () => circuit("rc", V("V1", "in", "0", { type: "pulse", v1: 0, v2: 5, td: 5e-4, tr: 1e-6, tf: 1e-6, pw: 3e-3, per: 0 }), R("R1", "in", "out", 1e3), C("C1", "out", "0", 1e-6), R("R2", "out", "0", 4.7e3));
const withheldCodes = (v: ReturnType<typeof gradeAnswer>): WithheldCode[] => (v.kind === "withheld" ? v.reasons.map((r) => r.code) : []);

test("answer parsing: SI prefixes, units, unicode minus", () => {
  const ok = (t: string, u: "V" | "A", want: number) => { const p = parseAnswer(t, u); assert.ok(p.ok && Math.abs(p.value - want) <= 1e-12 * Math.max(1, Math.abs(want)), `${t} -> ${JSON.stringify(p)}`); };
  ok("3.9", "V", 3.9); ok("3.9V", "V", 3.9); ok("3.9 V", "V", 3.9); ok("3900 mV", "V", 3.9); ok("3900mV", "V", 3.9);
  ok("−1.2", "V", -1.2); ok("4.98 mA", "A", 4.98e-3); ok("2e-3", "A", 2e-3); ok("1.5 kV", "V", 1500); ok("2 MV", "V", 2e6); ok("12 µA", "A", 12e-6);
});
test("answer parsing rejects ambiguity and wrong units", () => {
  for (const [t, u] of [["", "V"], ["3,9", "V"], ["3,900", "V"], ["abc", "V"], ["3.9 A", "V"], ["4.98 mV", "A"], ["3.9 volts", "V"], ["1..2", "V"]] as const)
    assert.equal(parseAnswer(t, u).ok, false, t);
});
test("unparseable answer is invalid_input, not a verdict", () => {
  assert.equal(gradeAnswer(base({ answer: "five" })).kind, "invalid_input");
});

test("happy path: correct / close / incorrect", () => {
  assert.equal(gradeAnswer(base({ answer: "5" })).kind, "correct");
  assert.equal(gradeAnswer(base({ answer: "5.05 V" })).kind, "correct");
  assert.equal(gradeAnswer(base({ answer: "5.3" })).kind, "close");
  assert.equal(gradeAnswer(base({ answer: "2.5" })).kind, "incorrect");
  // every verdict names the engine that produced the reference
  for (const a of ["5", "5.3", "2.5"]) { const v = gradeAnswer(base({ answer: a })); assert.ok(v.kind !== "withheld" && v.kind !== "invalid_input" && v.engine === "preview" && /preview simulation/.test(v.message), a); }
});

test("invalid circuit -> withheld (and no reference value leaks)", () => {
  const v = gradeAnswer(base({ circuit: circuit("bad", V("V1", "a", "b", 1), R("R1", "a", "b", 1)) }));
  assert.equal(v.kind, "withheld");
  assert.ok(withheldCodes(v).includes("CIRCUIT_INVALID"));
  assert.ok(!("reference" in v));
});
test("unconfirmed readings -> withheld, names them", () => {
  const v = gradeAnswer(base({ unconfirmed: ["R2"] }));
  assert.deepEqual(withheldCodes(v), ["UNCONFIRMED_PARTS"]);
});
test("ambiguous junctions -> withheld", () => {
  assert.deepEqual(withheldCodes(gradeAnswer(base({ ambiguousJunctions: [["out", "x"]] }))), ["AMBIGUOUS_JUNCTIONS"]);
});
test("unsupported parts (e.g. a recognised diode) -> withheld", () => {
  assert.deepEqual(withheldCodes(gradeAnswer(base({ unsupported: [{ id: "D1", kind: "diode" }] }))), ["UNSUPPORTED_PARTS"]);
});
test("validation warnings must be acknowledged before grading", () => {
  const dang = circuit("d", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), R("R2", "out", "0", 1e3), R("R3", "out", "tip", 1e3));
  assert.deepEqual(withheldCodes(gradeAnswer(base({ circuit: dang }))), ["UNACKNOWLEDGED_WARNINGS"]);
  assert.equal(gradeAnswer(base({ circuit: dang, warningsAcknowledged: true })).kind, "correct");
});
test("graph match must be proven when supplied", () => {
  for (const st of ["mismatch", "ambiguous", "inconclusive"] as const) assert.deepEqual(withheldCodes(gradeAnswer(base({ matchStatus: st }))), ["MATCH_NOT_PROVEN"], st);
  assert.equal(gradeAnswer(base({ matchStatus: "match" })).kind, "correct");
});
test("engine requirement: preview cannot stand in for ngspice", () => {
  assert.deepEqual(withheldCodes(gradeAnswer(base({ requireEngine: "ngspice" }))), ["ENGINE_NOT_ALLOWED"]);
  assert.equal(gradeAnswer(base({ requireEngine: "preview" })).kind, "correct");
});
test("measurement unavailable: missing node, wrong analysis, time beyond the run", () => {
  assert.deepEqual(withheldCodes(gradeAnswer(base({ measure: { kind: "op-voltage", node: "nope" } }))), ["MEASUREMENT_UNAVAILABLE"]);
  assert.deepEqual(withheldCodes(gradeAnswer(base({ measure: { kind: "tran-voltage-at", node: "out", t: 1e-3 } }))), ["MEASUREMENT_UNAVAILABLE"]);
  assert.deepEqual(withheldCodes(gradeAnswer({ ...base(), circuit: rc(), analysis: { type: "tran", step: 5e-6, stop: 6e-3 }, measure: { kind: "tran-voltage-at", node: "out", t: 9e-3 } })), ["MEASUREMENT_UNAVAILABLE"]);
});
test("simulation failure (step limit) -> withheld", () => {
  const v = gradeAnswer({ ...base(), circuit: rc(), analysis: { type: "tran", step: 1e-9, stop: 6e-3 }, measure: { kind: "tran-voltage-at", node: "out", t: 3e-3 } });
  assert.deepEqual(withheldCodes(v), ["SIMULATION_FAILED"]);
});
test("numerical uncertainty: a too-coarse time step is caught by step halving", () => {
  const coarse = gradeAnswer({ ...base({ answer: "3.92" }), circuit: rc(), analysis: { type: "tran", step: 2.5e-4, stop: 6e-3 }, measure: { kind: "tran-voltage-at", node: "out", t: 1e-3 } });
  assert.deepEqual(withheldCodes(coarse), ["NUMERICAL_UNCERTAINTY"]);
  const fine = gradeAnswer({ ...base({ answer: "3.92" }), circuit: rc(), analysis: { type: "tran", step: 5e-6, stop: 6e-3 }, measure: { kind: "tran-voltage-at", node: "out", t: 3e-3 } });
  assert.equal(fine.kind, "correct", JSON.stringify(fine));
});
test("several doubts are all reported together", () => {
  const v = gradeAnswer(base({ unconfirmed: ["R1"], unsupported: [{ id: "Q1", kind: "bjt" }], requireEngine: "ngspice" }));
  assert.deepEqual(withheldCodes(v).sort(), ["ENGINE_NOT_ALLOWED", "UNCONFIRMED_PARTS", "UNSUPPORTED_PARTS"]);
});
test("near-zero reference uses the absolute floor (no divide-by-zero verdicts)", () => {
  // balanced bridge: v(a) - v(b) = 0; measure current through the bridge arm
  const br = circuit("br", V("V1", "t", "0", 10), R("R1", "t", "a", 1e3), R("R2", "a", "0", 2e3), R("R3", "t", "b", 5e3), R("R4", "b", "0", 10e3), R("R5", "a", "b", 470));
  const v = gradeAnswer({ ...base({ answer: "0", unit: "A" }), circuit: br, measure: { kind: "op-current", component: "R5" } });
  assert.equal(v.kind, "correct");
  const w = gradeAnswer({ ...base({ answer: "1 mA", unit: "A" }), circuit: br, measure: { kind: "op-current", component: "R5" } });
  assert.equal(w.kind, "incorrect");
});
test("property: no verdict is ever produced when any doubt flag is set (200 combinations)", () => {
  const flags: Array<Partial<GradeInput>> = [{ unconfirmed: ["R1"] }, { ambiguousJunctions: [["in", "out"]] }, { unsupported: [{ id: "D1", kind: "diode" }] }, { matchStatus: "inconclusive" }, { requireEngine: "ngspice" }];
  let n = 0;
  for (let mask = 1; mask < 1 << flags.length; mask++) {
    for (const answer of ["5", "4.9", "0", "-5", "100", "5 V", "5000 mV"]) {
      const over = Object.assign({}, ...flags.filter((_, i) => mask & (1 << i)));
      const v = gradeAnswer(base({ ...over, answer }));
      assert.equal(v.kind, "withheld", `mask ${mask} answer ${answer}`);
      n++;
    }
  }
  assert.equal(n, 217);
});
test("current source circuits grade too (I direction respected)", () => {
  const c = circuit("is", I("I1", "0", "n", 2e-3), R("R1", "n", "0", 1e3));
  assert.equal(gradeAnswer({ ...base({ answer: "2" }), circuit: c, measure: { kind: "op-voltage", node: "n" } }).kind, "correct");
  assert.equal(gradeAnswer({ ...base({ answer: "-2" }), circuit: c, measure: { kind: "op-voltage", node: "n" } }).kind, "incorrect");
});

test("V4: recognition doubts withhold until acknowledged", () => {
  const d = ["The two independent reads disagree about how the wires connect."];
  assert.deepEqual(withheldCodes(gradeAnswer(base({ recognitionDoubts: d }))), ["RECOGNITION_UNCERTAIN"]);
  assert.equal(gradeAnswer(base({ recognitionDoubts: d, recognitionDoubtsAcknowledged: true })).kind, "correct");
  assert.equal(gradeAnswer(base({ recognitionDoubts: [] })).kind, "correct");
});
