// Authored by Claude. Property-based tests with a seeded PRNG (fast-check could not be installed offline).
// Every failure message includes the seed so it can be replayed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Circuit, OpResult, solve } from "../src/index.ts";
import { randomResistorNetwork } from "./helpers.ts";

const SEEDS = Array.from({ length: 500 }, (_, i) => i + 1);

function opOf(c: Circuit): OpResult {
  const r = solve(c, { type: "op" });
  assert.ok(r.ok, `${c.title}: ${!r.ok ? r.error.message : ""}`);
  return r as OpResult;
}

test("KCL: currents into every node sum to ~0", () => {
  for (const seed of SEEDS) {
    const c = randomResistorNetwork(seed);
    const r = opOf(c);
    const net = new Map<string, number>();
    let scale = 0;
    for (const k of c.components) {
      const i = r.currents[k.id];
      scale = Math.max(scale, Math.abs(i));
      net.set(k.nodes[0], (net.get(k.nodes[0]) ?? 0) - i);
      net.set(k.nodes[1], (net.get(k.nodes[1]) ?? 0) + i);
    }
    for (const [n, s] of net) assert.ok(Math.abs(s) <= 1e-9 * Math.max(scale, 1e-12), `seed ${seed} node ${n}: ${s}`);
  }
});

test("Tellegen: absorbed power sums to ~0", () => {
  for (const seed of SEEDS) {
    const r = opOf(randomResistorNetwork(seed));
    const ps = Object.values(r.power);
    const total = ps.reduce((a, b) => a + b, 0);
    const scale = Math.max(...ps.map(Math.abs), 1e-15);
    assert.ok(Math.abs(total) <= 1e-9 * scale, `seed ${seed}: ${total}`);
  }
});

test("resistors only absorb power", () => {
  for (const seed of SEEDS) {
    const c = randomResistorNetwork(seed);
    const r = opOf(c);
    for (const k of c.components) if (k.kind === "R") assert.ok(r.power[k.id] >= -1e-15, `seed ${seed} ${k.id}`);
  }
});

test("linearity: scaling the source by k scales every voltage by k", () => {
  for (const seed of SEEDS.slice(0, 200)) {
    const c = randomResistorNetwork(seed);
    const base = opOf(c);
    const k = -3.7;
    const scaled: Circuit = {
      ...c,
      components: c.components.map((x) => (x.kind === "V" ? { ...x, wave: { type: "dc", value: (x.wave as { value: number }).value * k } } : x)),
    };
    const r = opOf(scaled);
    for (const n of Object.keys(base.voltages)) {
      const want = base.voltages[n] * k;
      assert.ok(Math.abs(r.voltages[n] - want) <= 1e-9 * Math.max(1, Math.abs(want)), `seed ${seed} node ${n}`);
    }
  }
});

test("maximum principle: with one source, every node voltage lies between 0 and the source voltage", () => {
  for (const seed of SEEDS) {
    const c = randomResistorNetwork(seed);
    const vs = (c.components[0].wave as { value: number }).value;
    const lo = Math.min(0, vs), hi = Math.max(0, vs);
    const r = opOf(c);
    for (const [n, v] of Object.entries(r.voltages)) assert.ok(v >= lo - 1e-9 && v <= hi + 1e-9, `seed ${seed} node ${n}: ${v} not in [${lo}, ${hi}]`);
  }
});

test("relabelling nodes does not change the physics", () => {
  for (const seed of SEEDS.slice(0, 200)) {
    const c = randomResistorNetwork(seed);
    const map = (n: string) => (n === "0" ? "0" : `z_${n}`);
    const relabelled: Circuit = { ...c, components: c.components.map((x) => ({ ...x, nodes: [map(x.nodes[0]), map(x.nodes[1])] as [string, string] })) };
    const a = opOf(c), b = opOf(relabelled);
    for (const n of Object.keys(a.voltages)) assert.ok(Math.abs(a.voltages[n] - b.voltages[map(n)]) <= 1e-9 * Math.max(1, Math.abs(a.voltages[n])), `seed ${seed} ${n}`);
  }
});
