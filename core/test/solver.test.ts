// Authored by Claude. Solver vs closed-form answers (NOT vs ngspice — see HANDOFF).
import { test } from "node:test";
import assert from "node:assert/strict";
import { OpResult, TranResult, solve } from "../src/index.ts";
import { C, I, L, R, V, circuit, close } from "./helpers.ts";

const op = (c: ReturnType<typeof circuit>) => {
  const r = solve(c, { type: "op" });
  assert.ok(r.ok, JSON.stringify(!r.ok && r.error));
  return r as OpResult;
};

test("voltage divider", () => {
  const r = op(circuit("d", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), R("R2", "out", "0", 1e3)));
  assert.ok(close(r.voltages.out, 5));
  assert.ok(close(r.currents.R1, 5e-3));
  assert.ok(close(r.currents.V1, -5e-3), "SPICE sign: delivering source has negative current");
  assert.ok(close(r.power.V1, -0.05));
});

test("series-parallel network", () => {
  // 12 V -> 2k -> node m; m -> (3k || 6k = 2k) -> 0. v(m) = 6 V
  const r = op(circuit("sp", V("V1", "a", "0", 12), R("R1", "a", "m", 2e3), R("R2", "m", "0", 3e3), R("R3", "m", "0", 6e3)));
  assert.ok(close(r.voltages.m, 6));
  assert.ok(close(r.currents.R2, 2e-3));
  assert.ok(close(r.currents.R3, 1e-3));
});

test("balanced Wheatstone bridge carries no current in the bridge arm", () => {
  const r = op(circuit("wb", V("V1", "t", "0", 10), R("R1", "t", "a", 1e3), R("R2", "a", "0", 2e3), R("R3", "t", "b", 5e3), R("R4", "b", "0", 10e3), R("R5", "a", "b", 470)));
  assert.ok(Math.abs(r.currents.R5) < 1e-15);
  assert.ok(close(r.voltages.a, 20 / 3));
});

test("current source into a resistor (SPICE direction)", () => {
  // I1 0 n 2m: current flows from 0 through source into n, so v(n) = +2m * 1k = 2 V
  const r = op(circuit("is", I("I1", "0", "n", 2e-3), R("R1", "n", "0", 1e3)));
  assert.ok(close(r.voltages.n, 2));
});

test("DC: capacitor is open, inductor is short", () => {
  const r = op(circuit("lc", V("V1", "a", "0", 9), R("R1", "a", "b", 1e3), L("L1", "b", "c", 1e-3), R("R2", "c", "0", 2e3), C("C1", "b", "0", 1e-6)));
  assert.ok(close(r.voltages.b, 6));
  assert.ok(close(r.voltages.c, 6));
  assert.equal(r.currents.C1, 0);
  assert.ok(close(r.currents.L1, 3e-3));
});

test("RC charging matches 1 - e^(-t/RC) within 0.2% (backward Euler, h = RC/2000)", () => {
  const RC = 1e3 * 1e-6;
  const c = circuit("rc", V("V1", "a", "0", { type: "pulse", v1: 0, v2: 5, td: 0, tr: 0, tf: 0, pw: 1, per: 0 }), R("R1", "a", "b", 1e3), C("C1", "b", "0", 1e-6));
  const r = solve(c, { type: "tran", step: RC / 2000, stop: 5 * RC }) as TranResult;
  assert.ok(r.ok);
  for (const mult of [0.5, 1, 2, 3]) {
    const k = Math.round((mult * RC) / (RC / 2000));
    const want = 5 * (1 - Math.exp(-r.time[k] / RC));
    assert.ok(Math.abs(r.voltages.b[k] - want) < 0.002 * 5, `t=${mult}RC got ${r.voltages.b[k]} want ${want}`);
  }
});

test("RL current rise matches (V/R)(1 - e^(-tR/L)) within 0.2%", () => {
  const tau = 10e-3 / 100;
  const c = circuit("rl", V("V1", "a", "0", { type: "pulse", v1: 0, v2: 1, td: 0, tr: 0, tf: 0, pw: 1, per: 0 }), R("R1", "a", "b", 100), L("L1", "b", "0", 10e-3));
  const r = solve(c, { type: "tran", step: tau / 2000, stop: 4 * tau }) as TranResult;
  assert.ok(r.ok);
  const k = 2000;
  const want = 0.01 * (1 - Math.exp(-r.time[k] / tau));
  assert.ok(Math.abs(r.currents.L1[k] - want) < 0.002 * 0.01, `${r.currents.L1[k]} vs ${want}`);
});

test("transient starts from the DC operating point (SPICE default, no UIC)", () => {
  const c = circuit("ic", V("V1", "a", "0", 5), R("R1", "a", "b", 1e3), C("C1", "b", "0", 1e-6));
  const r = solve(c, { type: "tran", step: 1e-5, stop: 1e-3 }) as TranResult;
  assert.ok(r.ok);
  assert.ok(close(r.voltages.b[0], 5));
  assert.ok(r.voltages.b.every((v) => close(v, 5, 1e-9)));
});

test("sine source into resistor follows the source", () => {
  const c = circuit("sin", V("V1", "a", "0", { type: "sin", vo: 1, va: 2, freq: 50, td: 0 }), R("R1", "a", "0", 10));
  const r = solve(c, { type: "tran", step: 1e-4, stop: 0.02 }) as TranResult;
  assert.ok(r.ok);
  const k = 50; // t = 5 ms = quarter period
  assert.ok(close(r.voltages.a[k], 3, 1e-9));
});
