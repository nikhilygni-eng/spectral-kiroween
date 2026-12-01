// Authored by Claude. Graph-matching contract tests on Claude's own model.
// These do NOT use the frozen benchmark (not available) and do NOT touch Task 3.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Circuit, joinNodes, matchCircuits } from "../src/index.ts";
import { C, I, L, R, V, circuit, randomResistorNetwork, rng } from "./helpers.ts";

const divider = () => circuit("div", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), R("R2", "out", "0", 2.2e3));
const bridge = () => circuit("br", V("V1", "t", "0", 10), R("R1", "t", "a", 1e3), R("R2", "a", "0", 2e3), R("R3", "t", "b", 5e3), R("R4", "b", "0", 10e3), R("R5", "a", "b", 470));
const rc = () => circuit("rc", V("V1", "in", "0", { type: "pulse", v1: 0, v2: 5, td: 5e-4, tr: 1e-6, tf: 1e-6, pw: 3e-3, per: 0 }), R("R1", "in", "out", 1e3), C("C1", "out", "0", 1e-6), R("R2", "out", "0", 4.7e3));
const codes = (r: ReturnType<typeof matchCircuits>) => r.diffs.map((d) => d.code);

// ---------- positive cases ----------

test("identical circuits match", () => {
  const r = matchCircuits(divider(), divider());
  assert.equal(r.status, "match");
  assert.deepEqual(r.diffs, []);
});

test("node renaming does not matter (ground must stay ground)", () => {
  const cand = circuit("x", V("Va", "top", "0", 10), R("Ra", "top", "mid", 1e3), R("Rb", "mid", "0", 2.2e3));
  const r = matchCircuits(cand, divider());
  assert.equal(r.status, "match");
  assert.equal(r.nodeMap!.mid, "out");
  assert.equal(r.componentMap!.Rb, "R2");
});

test("component order does not matter", () => {
  const d = divider();
  const r = matchCircuits({ ...d, components: [...d.components].reverse() }, divider());
  assert.equal(r.status, "match");
});

test("resistor, capacitor and inductor orientation does not matter", () => {
  const cand = circuit("o", V("V1", "in", "0", 10), R("R1", "out", "in", 1e3), R("R2", "0", "out", 2.2e3));
  assert.equal(matchCircuits(cand, divider()).status, "match");
  const lc = (flip: boolean) => circuit("lc", V("V1", "a", "0", 1), L("L1", flip ? "b" : "a", flip ? "a" : "b", 1e-3), C("C1", flip ? "0" : "b", flip ? "b" : "0", 1e-6), R("R1", "b", "0", 10));
  assert.equal(matchCircuits(lc(true), lc(false)).status, "match");
});

test("values within tolerance match; tolerance is the caller's", () => {
  const cand = circuit("t", V("V1", "in", "0", 10), R("R1", "in", "out", 1.005e3), R("R2", "out", "0", 2.2e3));
  assert.equal(matchCircuits(cand, divider(), { relTol: 0.01 }).status, "match");
  assert.equal(matchCircuits(cand, divider(), { relTol: 0.001 }).status, "mismatch");
});

test("parallel parts with different values are paired by value, not by order", () => {
  const ref = circuit("p", V("V1", "a", "0", 5), R("R1", "a", "0", 100), R("R2", "a", "0", 220));
  const cand = circuit("p", V("V1", "a", "0", 5), R("Rx", "a", "0", 220), R("Ry", "a", "0", 100));
  const r = matchCircuits(cand, ref);
  assert.equal(r.status, "match");
  assert.equal(r.componentMap!.Rx, "R2");
});

test("symmetric circuits (bridge) match under relabelling", () => {
  const cand = circuit("b2", V("Vs", "p", "0", 10), R("A", "p", "y", 5e3), R("B", "y", "0", 10e3), R("Cc", "p", "x", 1e3), R("D", "x", "0", 2e3), R("E", "y", "x", 470));
  assert.equal(matchCircuits(cand, bridge()).status, "match");
});

test("transient sources compare all waveform parameters", () => {
  assert.equal(matchCircuits(rc(), rc()).status, "match");
});

// ---------- negative cases ----------

test("incorrect value (4.7 Ω read instead of 4.7 kΩ) is a VALUE_MISMATCH naming the part", () => {
  const cand = rc();
  cand.components[3] = R("R2", "out", "0", 4.7);
  const r = matchCircuits(cand, rc());
  assert.equal(r.status, "mismatch");
  assert.deepEqual(codes(r), ["VALUE_MISMATCH"]);
  assert.deepEqual(r.diffs[0].candidateIds, ["R2"]);
  assert.deepEqual(r.diffs[0].referenceIds, ["R2"]);
});

test("wrong source waveform parameter is a VALUE_MISMATCH", () => {
  const cand = rc();
  cand.components[0] = V("V1", "in", "0", { type: "pulse", v1: 0, v2: 5, td: 5e-4, tr: 1e-6, tf: 1e-6, pw: 1e-3, per: 0 });
  assert.deepEqual(codes(matchCircuits(cand, rc())), ["VALUE_MISMATCH"]);
});

test("reversed voltage source is POLARITY_REVERSED", () => {
  const cand = circuit("rev", V("V1", "0", "in", 10), R("R1", "in", "out", 1e3), R("R2", "out", "0", 2.2e3));
  const r = matchCircuits(cand, divider());
  assert.deepEqual(codes(r), ["POLARITY_REVERSED"]);
  assert.deepEqual(r.diffs[0].candidateIds, ["V1"]);
});

test("reversed current source is POLARITY_REVERSED", () => {
  const ref = circuit("i", I("I1", "0", "n", 1e-3), R("R1", "n", "0", 1e3), R("R2", "n", "m", 1e3), R("R3", "m", "0", 2e3));
  const cand = circuit("i", I("I1", "n", "0", 1e-3), R("R1", "n", "0", 1e3), R("R2", "n", "m", 1e3), R("R3", "m", "0", 2e3));
  assert.deepEqual(codes(matchCircuits(cand, ref)), ["POLARITY_REVERSED"]);
});

test("missing wire (node split in two) is MISSING_WIRE with the two nodes", () => {
  const cand = circuit("mw", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), R("R2", "out2", "0", 2.2e3));
  const r = matchCircuits(cand, divider());
  assert.deepEqual(codes(r), ["MISSING_WIRE"]);
  assert.deepEqual(r.diffs[0].candidateNodes!.sort(), ["out", "out2"]);
});

test("extra wire (short across R2) is EXTRA_WIRE", () => {
  const ref = circuit("s", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), R("R2", "out", "mid", 1e3), R("R3", "mid", "0", 1e3));
  const cand = circuit("s", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), R("R2", "out", "out", 1e3), R("R3", "out", "0", 1e3));
  assert.deepEqual(codes(matchCircuits(cand, ref)), ["EXTRA_WIRE"]);
});

test("capacitor recognised as resistor is KIND_MISMATCH", () => {
  const cand = rc();
  cand.components[2] = R("C1", "out", "0", 1e3);
  const r = matchCircuits(cand, rc());
  assert.deepEqual(codes(r), ["KIND_MISMATCH"]);
  assert.deepEqual(r.diffs[0].candidateIds, ["C1"]);
});

test("missing and extra components are named", () => {
  const missing = circuit("m", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3));
  const extra = circuit("e", ...divider().components, R("R9", "out", "0", 1e6));
  const m = matchCircuits(missing, divider());
  assert.deepEqual(codes(m), ["MISSING_COMPONENT"]);
  assert.deepEqual(m.diffs[0].referenceIds, ["R2"]);
  const e = matchCircuits(extra, divider());
  assert.deepEqual(codes(e), ["EXTRA_COMPONENT"]);
  assert.deepEqual(e.diffs[0].candidateIds, ["R9"]);
});

test("ground on the wrong node does not match", () => {
  const cand = circuit("g", V("V1", "0", "x", 10), R("R1", "0", "out", 1e3), R("R2", "out", "x", 2.2e3));
  assert.equal(matchCircuits(cand, divider()).status, "mismatch");
});

test("two edits away gives TOPOLOGY_MISMATCH, never a false single diagnosis", () => {
  const cand = circuit("far", V("V1", "0", "in", 10), R("R1", "in", "a", 1e3), C("C9", "out", "0", 1e-6));
  assert.deepEqual(codes(matchCircuits(cand, divider())), ["TOPOLOGY_MISMATCH"]);
});

// ---------- ambiguous connections ----------

test("ambiguous crossing: verdict depends on the junction -> 'ambiguous'", () => {
  // drawn: R2's top end crosses the out wire; recogniser unsure if it is a junction
  const cand = circuit("amb", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), R("R2", "x", "0", 2.2e3));
  const r = matchCircuits(cand, divider(), { ambiguousJunctions: [["out", "x"]] });
  assert.equal(r.status, "ambiguous");
  assert.deepEqual(r.resolutions!.map((x) => x.status), ["mismatch", "match"]);
});

test("ambiguous junction that doesn't change the verdict resolves to match", () => {
  // joining a node to itself-equivalent: both resolutions identical -> match
  const r = matchCircuits(divider(), divider(), { ambiguousJunctions: [["out", "out"]] });
  assert.equal(r.status, "match");
});

test("ambiguous junction where neither resolution matches stays a mismatch", () => {
  const cand = circuit("n", V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), R("R2", "x", "0", 99));
  const r = matchCircuits(cand, divider(), { ambiguousJunctions: [["out", "x"]] });
  assert.equal(r.status, "mismatch");
});

test("joinNodes keeps ground as the surviving name", () => {
  const j = joinNodes(divider(), [["out", "0"]]);
  assert.ok(j.components.every((k) => k.nodes.every((n) => n !== "out")));
});

// ---------- properties ----------

function scramble(c: Circuit, seed: number): Circuit {
  const r = rng(seed);
  const names = new Map<string, string>();
  const rename = (n: string) => (n === "0" ? "0" : names.get(n) ?? (names.set(n, `q${names.size}_${r.int(0, 999)}`), names.get(n)!));
  const comps = c.components.map((k) => {
    const flip = k.kind === "R" && r.next() < 0.5;
    const nodes = (flip ? [k.nodes[1], k.nodes[0]] : k.nodes).map(rename) as [string, string];
    return { ...k, id: `x${k.id}`, nodes };
  });
  for (let i = comps.length - 1; i > 0; i--) { const j = r.int(0, i); [comps[i], comps[j]] = [comps[j], comps[i]]; }
  return { ...c, components: comps };
}

test("property: rename + reorder + flip resistors always matches (300 random circuits)", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const c = randomResistorNetwork(seed);
    const r = matchCircuits(scramble(c, seed * 31), c);
    assert.equal(r.status, "match", `seed ${seed}`);
  }
});

test("property: changing one resistor by 50% gives exactly one VALUE_MISMATCH (300 circuits)", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const c = randomResistorNetwork(seed);
    const r = rng(seed * 101);
    const idx = r.int(1, c.components.length - 1);
    const bad = { ...c, components: c.components.map((k, i) => (i === idx ? { ...k, value: k.value! * 1.5 } : k)) };
    const res = matchCircuits(scramble(bad, seed), c);
    assert.equal(res.status, "mismatch", `seed ${seed}`);
    assert.deepEqual(codes(res), ["VALUE_MISMATCH"], `seed ${seed}`);
  }
});

test("property: splitting a node (one terminal moved to a new node) never matches (300 circuits)", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const c = randomResistorNetwork(seed);
    const r = rng(seed * 7);
    const idx = r.int(1, c.components.length - 1);
    const k = c.components[idx];
    if (k.nodes[0] === k.nodes[1]) continue;
    const split = { ...c, components: c.components.map((x, i) => (i === idx ? { ...x, nodes: [x.nodes[0], "split_new"] as [string, string] } : x)) };
    const res = matchCircuits(split, c);
    assert.notEqual(res.status, "match", `seed ${seed}`);
  }
});
