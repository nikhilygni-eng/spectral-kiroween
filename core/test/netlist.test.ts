// Authored by Claude. Netlist generation regressions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { NetlistError, toNetlist } from "../src/index.ts";
import { C, L, R, V, circuit, randomResistorNetwork, rng } from "./helpers.ts";

test("golden: voltage divider .op", () => {
  const c = circuit("Voltage divider", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), R("R2", "out", "0", 2.2e3));
  assert.equal(toNetlist(c, { type: "op" }), ["* Voltage divider", "V1 in 0 DC 10", "R1 in out 1k", "R2 out 0 2.2k", ".op", ".end", ""].join("\n"));
});

test("golden: RC with PULSE and RL with SIN, .tran", () => {
  const c = circuit(
    "RC + RL",
    V("V1", "a", "0", { type: "pulse", v1: 0, v2: 5, td: 0, tr: 1e-6, tf: 1e-6, pw: 1e-3, per: 2e-3 }),
    R("R1", "a", "b", 1e3),
    C("C1", "b", "0", 1e-6),
    V("V2", "s", "0", { type: "sin", vo: 0, va: 1, freq: 1e3, td: 0 }),
    R("R2", "s", "t", 100),
    L("L1", "t", "0", 10e-3),
  );
  assert.equal(
    toNetlist(c, { type: "tran", step: 1e-5, stop: 5e-3 }),
    [
      "* RC + RL",
      "V1 a 0 PULSE(0 5 0 1u 1u 1m 2m)",
      "V2 s 0 SIN(0 1 1k 0)",
      "R1 a b 1k",
      "R2 s t 100",
      "C1 b 0 1u",
      "L1 t 0 10m",
      ".tran 10u 5m",
      ".end",
      "",
    ].join("\n"),
  );
});

test("ids without the kind letter get it prefixed", () => {
  const c = circuit("p", V("src", "a", "0", 1), R("load", "a", "0", 50));
  const n = toNetlist(c, { type: "op" });
  assert.match(n, /^Vsrc a 0 DC 1$/m);
  assert.match(n, /^Rload a 0 50$/m);
});

test("SPICE name collisions are refused", () => {
  const c = circuit("col", V("V1", "a", "0", 1), R("R1", "a", "0", 1), R("1", "a", "0", 2));
  assert.throws(() => toNetlist(c, { type: "op" }), NetlistError);
});

test("refuses to emit for an invalid circuit and carries the issues", () => {
  const c = circuit("bad", V("V1", "a", "b", 1), R("R1", "a", "b", 1));
  try {
    toNetlist(c, { type: "op" });
    assert.fail("should throw");
  } catch (e) {
    assert.ok(e instanceof NetlistError);
    assert.ok(e.issues.some((i) => i.code === "NO_GROUND"));
  }
});

test("multi-line titles cannot inject directives", () => {
  const c = circuit("hi\n.include evil\n", V("V1", "a", "0", 1), R("R1", "a", "0", 1));
  const n = toNetlist(c, { type: "op" });
  assert.equal(n.split("\n").filter((l) => l.startsWith(".include")).length, 0);
  assert.equal(n.split("\n")[0], "* hi .include evil");
});

test("invalid .tran settings are refused", () => {
  const c = circuit("t", V("V1", "a", "0", 1), R("R1", "a", "0", 1));
  for (const [step, stop] of [[0, 1], [-1, 1], [2, 1], [1, Infinity]]) assert.throws(() => toNetlist(c, { type: "tran", step, stop }), NetlistError);
});

test("property: netlist is independent of component order (300 random circuits)", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const c = randomResistorNetwork(seed);
    const base = toNetlist(c, { type: "op" });
    const r = rng(seed * 7919);
    const shuffled = [...c.components];
    for (let i = shuffled.length - 1; i > 0; i--) { const j = r.int(0, i); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]; }
    assert.equal(toNetlist({ ...c, components: shuffled }, { type: "op" }), base, `seed ${seed}`);
  }
});

test("property: every element line has exactly 4 fields or a source spec, and ends with .end", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const lines = toNetlist(randomResistorNetwork(seed), { type: "op" }).trimEnd().split("\n");
    assert.equal(lines.at(-1), ".end");
    for (const l of lines.slice(1, -2)) assert.match(l, /^[RV]\w+ \w+ \w+ (DC )?-?[\d.]+(e[+-]?\d+)?(T|G|Meg|k|m|u|n|p|f)?$/, l);
  }
});
