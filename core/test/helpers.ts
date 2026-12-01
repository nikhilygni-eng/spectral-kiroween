// Test helpers — authored by Claude.
import { Circuit, Component, Waveform } from "../src/index.ts";

export const R = (id: string, a: string, b: string, value: number): Component => ({ id, kind: "R", nodes: [a, b], value });
export const C = (id: string, a: string, b: string, value: number): Component => ({ id, kind: "C", nodes: [a, b], value });
export const L = (id: string, a: string, b: string, value: number): Component => ({ id, kind: "L", nodes: [a, b], value });
export const V = (id: string, a: string, b: string, w: Waveform | number): Component => ({ id, kind: "V", nodes: [a, b], wave: typeof w === "number" ? { type: "dc", value: w } : w });
export const I = (id: string, a: string, b: string, w: Waveform | number): Component => ({ id, kind: "I", nodes: [a, b], wave: typeof w === "number" ? { type: "dc", value: w } : w });
export const circuit = (title: string, ...components: Component[]): Circuit => ({ title, components });

/** relative-or-absolute closeness */
export function close(actual: number, expected: number, rel = 1e-9, abs = 1e-12): boolean {
  return Math.abs(actual - expected) <= Math.max(abs, rel * Math.abs(expected));
}

/** Park–Miller minimal standard PRNG, seeded, so property-test failures are reproducible. */
export function rng(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
  return {
    next,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    logUniform: (lo: number, hi: number) => Math.exp(Math.log(lo) + next() * (Math.log(hi) - Math.log(lo))),
    pick: <T>(xs: T[]) => xs[Math.floor(next() * xs.length)],
  };
}

/** Random connected resistor network with one grounded DC voltage source. */
export function randomResistorNetwork(seed: number): Circuit {
  const r = rng(seed);
  const nNodes = r.int(2, 8);
  const nodes = ["0", ...Array.from({ length: nNodes }, (_, i) => `n${i + 1}`)];
  const comps: Component[] = [V("V1", "n1", "0", r.int(-24, 24) || 5)];
  let k = 1;
  // spanning tree guarantees a DC path from every node to ground
  for (let i = 1; i < nodes.length; i++) comps.push(R(`R${k++}`, nodes[i], nodes[r.int(0, i - 1)], r.logUniform(10, 1e6)));
  const extra = r.int(0, 2 * nNodes);
  for (let e = 0; e < extra; e++) {
    const a = r.pick(nodes), b = r.pick(nodes);
    if (a !== b) comps.push(R(`R${k++}`, a, b, r.logUniform(10, 1e6)));
  }
  return circuit(`random network ${seed}`, ...comps);
}
