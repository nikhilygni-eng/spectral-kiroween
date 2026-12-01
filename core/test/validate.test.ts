// Authored by Claude. Electrical connectivity, ground and recognition-error regressions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { validate, hasErrors, IssueCode } from "../src/index.ts";
import { C, I, L, R, V, circuit } from "./helpers.ts";

const codes = (c: ReturnType<typeof circuit>) => validate(c).map((i) => i.code);
const has = (c: ReturnType<typeof circuit>, code: IssueCode) => codes(c).includes(code);

test("a valid divider has no issues", () => {
  assert.deepEqual(validate(circuit("div", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), R("R2", "out", "0", 1e3))), []);
});

test("empty circuit", () => assert.ok(has(circuit("e"), "EMPTY")));

test("missing ground (recognizer missed the ground symbol)", () => {
  const c = circuit("ng", V("V1", "a", "b", 5), R("R1", "a", "b", 100));
  assert.ok(has(c, "NO_GROUND"));
});

test("floating subcircuit (recognizer missed a wire)", () => {
  const c = circuit("fl", V("V1", "a", "0", 5), R("R1", "a", "0", 100), R("R2", "x", "y", 100));
  const iss = validate(c).find((i) => i.code === "FLOATING_SUBCIRCUIT")!;
  assert.ok(iss);
  assert.deepEqual(iss.nodes.sort(), ["x", "y"]);
  assert.deepEqual(iss.componentIds, ["R2"]);
});

test("node reached only through a capacitor has no DC path", () => {
  const c = circuit("cap", V("V1", "a", "0", 5), C("C1", "a", "b", 1e-6), C("C2", "b", "0", 1e-6));
  const iss = validate(c).find((i) => i.code === "NO_DC_PATH")!;
  assert.ok(iss);
  assert.deepEqual(iss.nodes, ["b"]);
});

test("current sources in series have no DC path", () => {
  const c = circuit("ii", I("I1", "0", "m", 1e-3), I("I2", "m", "0", 1e-3));
  assert.ok(has(c, "NO_DC_PATH"));
});

test("parallel voltage sources form a voltage loop", () => {
  const c = circuit("vv", V("V1", "a", "0", 5), V("V2", "a", "0", 3), R("R1", "a", "0", 1e3));
  assert.ok(has(c, "VOLTAGE_LOOP"));
});

test("inductor across a voltage source is a DC voltage loop", () => {
  const c = circuit("vl", V("V1", "a", "0", 5), L("L1", "a", "0", 1e-3));
  assert.ok(has(c, "VOLTAGE_LOOP"));
});

test("shorted voltage source is an error; shorted resistor only a warning", () => {
  const v = validate(circuit("sv", V("V1", "a", "a", 5), R("R1", "a", "0", 1)));
  assert.ok(v.some((i) => i.code === "SELF_LOOP" && i.severity === "error"));
  const r = validate(circuit("sr", V("V1", "a", "0", 5), R("R1", "a", "0", 1), R("R2", "a", "a", 1)));
  assert.ok(r.some((i) => i.code === "SELF_LOOP" && i.severity === "warning"));
  assert.equal(hasErrors(r), false);
});

test("bad values: zero, negative, missing, NaN", () => {
  for (const v of [0, -5, NaN, undefined]) {
    const c = circuit("bv", V("V1", "a", "0", 5), { id: "R1", kind: "R", nodes: ["a", "0"], value: v as number });
    assert.ok(has(c, "BAD_VALUE"), String(v));
  }
  assert.ok(has(circuit("nw", { id: "V1", kind: "V", nodes: ["a", "0"] }, R("R1", "a", "0", 1)), "BAD_VALUE"));
});

test("duplicate ids (recognizer emitted the same label twice)", () => {
  assert.ok(has(circuit("d", V("V1", "a", "0", 5), R("R1", "a", "0", 1), R("R1", "a", "0", 2)), "DUPLICATE_ID"));
});

test("names that could inject SPICE directives are rejected", () => {
  assert.ok(has(circuit("inj", V("V1", "a", "0", 5), R("R1", "a", "0 \n.include /etc/passwd", 1)), "BAD_NAME"));
  assert.ok(has(circuit("inj2", V("V1", "a", "0", 5), R("R1;x", "a", "0", 1)), "BAD_NAME"));
});

test("dangling terminal is a warning, not an error", () => {
  const c = circuit("dang", V("V1", "a", "0", 5), R("R1", "a", "0", 1e3), R("R2", "a", "tip", 1e3));
  const iss = validate(c);
  const d = iss.find((i) => i.code === "DANGLING_NODE")!;
  assert.equal(d.severity, "warning");
  assert.deepEqual(d.nodes, ["tip"]);
  assert.equal(hasErrors(iss), false);
});
