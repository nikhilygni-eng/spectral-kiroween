// Authored by Claude. Simulation failures and timeouts must return structured errors, never throw or return NaN.
import { test } from "node:test";
import assert from "node:assert/strict";
import { luFactor, solve } from "../src/index.ts";
import { C, R, V, circuit } from "./helpers.ts";

const rc = circuit("rc", V("V1", "a", "0", 5), R("R1", "a", "b", 1e3), C("C1", "b", "0", 1e-6));

test("invalid circuit returns INVALID_CIRCUIT with issues, no throw", () => {
  const r = solve(circuit("x", V("V1", "a", "b", 1), R("R1", "a", "b", 1)), { type: "op" });
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.error.code, "INVALID_CIRCUIT");
    assert.ok(r.error.issues.length > 0);
  }
});

test("step limit is enforced before any work", () => {
  const r = solve(rc, { type: "tran", step: 1e-9, stop: 1 }, { maxSteps: 10_000 });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.error.code, "STEP_LIMIT");
});

test("timeout is enforced with an injected clock", () => {
  let t = 0;
  const r = solve(rc, { type: "tran", step: 1e-6, stop: 0.05 }, { timeoutMs: 5, now: () => (t += 1) });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.error.code, "TIMEOUT");
});

test("bad transient settings", () => {
  for (const [step, stop] of [[0, 1], [1, 0], [2, 1], [NaN, 1]]) {
    const r = solve(rc, { type: "tran", step, stop });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error.code, "BAD_ANALYSIS");
  }
});

test("singular matrix is detected by the LU factorisation", () => {
  assert.equal(luFactor([[1, 2], [2, 4]]), null);
  const s = luFactor([[2, 1], [1, 3]])!;
  const x = s([3, 5]);
  assert.ok(Math.abs(x[0] - 0.8) < 1e-12 && Math.abs(x[1] - 1.4) < 1e-12);
});

test("extreme but legal values stay finite", () => {
  const r = solve(circuit("ext", V("V1", "a", "0", 1), R("R1", "a", "b", 1e-3), R("R2", "b", "0", 1e9)), { type: "op" });
  assert.ok(r.ok);
  if (r.ok && r.type === "op") assert.ok(Object.values(r.voltages).every(Number.isFinite));
});
