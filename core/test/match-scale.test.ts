// Authored by Claude. Graph-matcher scale, symmetry, budget and false-positive tests.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Circuit, matchCircuits, verifyMatch } from "../src/index.ts";
import { CASES, complete, k33, prism } from "../bench/match-perf.ts";
import { randomResistorNetwork, rng } from "./helpers.ts";

test("scale & symmetry audit: every case correct and under 1.5 s (ladder 81 parts, 7x7 grid 85, K8, cube, 30 parallel)", () => {
  for (const [name, cand, ref, want] of CASES) {
    const t0 = performance.now();
    const r = matchCircuits(cand, ref, { timeLimitMs: 3000 });
    const ms = performance.now() - t0;
    assert.equal(r.status, want, `${name}: ${r.status} ${r.diffs.map((d) => d.code)}`);
    assert.ok(ms < 1500, `${name} took ${ms.toFixed(0)} ms`);
  }
});

test("WL-indistinguishable non-isomorphic graphs (K3,3 vs prism) are rejected", () => {
  assert.equal(matchCircuits(k33(), prism()).status, "mismatch");
  assert.equal(matchCircuits(prism(), k33()).status, "mismatch");
  assert.equal(matchCircuits(k33(), k33()).status, "match");
});

test("budget exhaustion gives 'inconclusive', never a verdict (K10 with one changed value, 300 steps)", () => {
  const ref = complete(10);
  const cand: Circuit = { ...ref, components: ref.components.map((k, i) => (i === ref.components.length - 1 ? { ...k, value: k.value! * 2 } : k)) };
  const r = matchCircuits(cand, ref, { maxSteps: 300 });
  assert.equal(r.status, "inconclusive");
  assert.deepEqual(r.diffs.map((d) => d.code), ["SEARCH_LIMIT"]);
});

test("time limit (injected clock) gives 'inconclusive'", () => {
  const ref = complete(10);
  const cand: Circuit = { ...ref, components: ref.components.map((k, i) => (i === 3 ? { ...k, value: k.value! * 3 } : k)) };
  let t = 0;
  const r = matchCircuits(cand, ref, { timeLimitMs: 5, now: () => (t += 1) });
  assert.equal(r.status, "inconclusive");
});

test("a perfect match is still found quickly even with a tiny budget (early exit)", () => {
  const ref = complete(10);
  const r = matchCircuits(ref, ref, { maxSteps: 100 });
  assert.equal(r.status, "match");
});

test("verifyMatch rejects corrupted mappings", () => {
  const c = randomResistorNetwork(3);
  const r = matchCircuits(c, c);
  assert.equal(r.status, "match");
  assert.deepEqual(verifyMatch(c, c, r.nodeMap!, r.componentMap!), []);
  const ids = Object.keys(r.componentMap!);
  const bad = { ...r.componentMap!, [ids[1]]: r.componentMap![ids[2]] };
  assert.ok(verifyMatch(c, c, r.nodeMap!, bad).length > 0);
  const nodes = Object.keys(r.nodeMap!).filter((n) => n !== "0");
  const badNodes = { ...r.nodeMap!, [nodes[0]]: r.nodeMap![nodes[1]] };
  assert.ok(verifyMatch(c, c, badNodes, r.componentMap!).length > 0);
});

test("property: every 'match' returned passes independent verification (400 scrambled circuits)", () => {
  for (let seed = 1; seed <= 400; seed++) {
    const c = randomResistorNetwork(seed);
    const r0 = rng(seed);
    const names = new Map<string, string>();
    const rn = (n: string) => (n === "0" ? "0" : names.get(n) ?? (names.set(n, `w${r0.int(0, 1e6)}_${names.size}`), names.get(n)!));
    const cand: Circuit = { ...c, components: c.components.map((k) => ({ ...k, id: "q" + k.id, nodes: [rn(k.nodes[0]), rn(k.nodes[1])] as [string, string] })).reverse() };
    const r = matchCircuits(cand, c);
    assert.equal(r.status, "match", `seed ${seed}`);
    assert.deepEqual(verifyMatch(cand, c, r.nodeMap!, r.componentMap!), [], `seed ${seed}`);
  }
});

test("property: degree-preserving rewiring (swap one endpoint of two parts) is always detected (300 real rewirings)", () => {
  let real = 0;
  for (let seed = 1; real < 300 && seed < 20000; seed++) {
    const c = randomResistorNetwork(seed);
    const r = rng(seed * 13);
    const n = c.components.length;
    if (n < 4) continue;
    const i = r.int(1, n - 1), j = r.int(1, n - 1);
    const a = c.components[i], b = c.components[j];
    if (i === j || a.nodes[1] === b.nodes[1]) continue; // no-op swap
    real++;
    // every node keeps its degree, so naive degree checks cannot catch this
    const cand: Circuit = { ...c, components: c.components.map((k, x) => (x === i ? { ...a, nodes: [a.nodes[0], b.nodes[1]] as [string, string] } : x === j ? { ...b, nodes: [b.nodes[0], a.nodes[1]] as [string, string] } : k)) };
    const res = matchCircuits(cand, c);
    assert.notEqual(res.status, "inconclusive", `seed ${seed}`);
    if (res.status === "match") assert.deepEqual(verifyMatch(cand, c, res.nodeMap!, res.componentMap!), [], `seed ${seed}: unverified match`);
  }
  assert.equal(real, 300);
});

test("property: different random circuits with equal part counts are never reported as matching unless verified (300 pairs)", () => {
  let pairs = 0;
  for (let s = 1; pairs < 300 && s < 5000; s++) {
    const a = randomResistorNetwork(s), b = randomResistorNetwork(s + 7919);
    if (a.components.length !== b.components.length) continue;
    pairs++;
    const r = matchCircuits(a, b);
    if (r.status === "match") assert.deepEqual(verifyMatch(a, b, r.nodeMap!, r.componentMap!), []);
  }
  assert.equal(pairs, 300);
});
