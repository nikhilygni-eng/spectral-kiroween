// Matcher performance audit (authored by Claude). Usage: tsx bench/match-perf.ts
import { Circuit, Component, matchCircuits } from "../src/index.ts";
const R = (id: string, a: string, b: string, v = 1e3): Component => ({ id, kind: "R", nodes: [a, b], value: v });
const V = (id: string, a: string, b: string, v = 5): Component => ({ id, kind: "V", nodes: [a, b], wave: { type: "dc", value: v } });
const C = (t: string, ...cs: Component[]): Circuit => ({ title: t, components: cs });

export function ladder(n: number): Circuit { const cs = [V("V1", "n0", "0")]; for (let i = 0; i < n; i++) { cs.push(R(`Rs${i}`, `n${i}`, `n${i + 1}`)); cs.push(R(`Rp${i}`, `n${i + 1}`, "0")); } return C("ladder", ...cs); }
export function grid(k: number): Circuit { const cs = [V("V1", "g0_0", "0")]; let j = 0; const n = (x: number, y: number) => (x === k - 1 && y === k - 1 ? "0" : `g${x}_${y}`);
  for (let x = 0; x < k; x++) for (let y = 0; y < k; y++) { if (x + 1 < k) cs.push(R(`R${j++}`, n(x, y), n(x + 1, y))); if (y + 1 < k) cs.push(R(`R${j++}`, n(x, y), n(x, y + 1))); } return C("grid", ...cs); }
export function complete(k: number): Circuit { const cs = [V("V1", "k1", "0")]; const ns = ["0", ...Array.from({ length: k - 1 }, (_, i) => `k${i + 1}`)]; let j = 0;
  for (let a = 0; a < k; a++) for (let b = a + 1; b < k; b++) cs.push(R(`R${j++}`, ns[a], ns[b])); return C("complete", ...cs); }
export function cube(): Circuit { const cs = [V("V1", "c0", "0")]; const n = (i: number) => (i === 7 ? "0" : `c${i}`); let j = 0;
  for (let a = 0; a < 8; a++) for (let bit = 0; bit < 3; bit++) { const b = a ^ (1 << bit); if (a < b) cs.push(R(`R${j++}`, n(a), n(b))); } return C("cube", ...cs); }
export function parallel(k: number): Circuit { const cs = [V("V1", "a", "0")]; for (let i = 0; i < k; i++) cs.push(R(`R${i}`, "a", "0")); return C("parallel", ...cs); }
/** K3,3 vs triangular prism: both 3-regular on 6 nodes, not isomorphic. No source, no ground; edges only. */
export function k33(): Circuit { const cs: Component[] = []; let j = 0; for (const a of ["a1", "a2", "a3"]) for (const b of ["b1", "b2", "b3"]) cs.push(R(`R${j++}`, a, b)); return C("k33", ...cs); }
export function prism(): Circuit { const e = [["t1", "t2"], ["t2", "t3"], ["t3", "t1"], ["u1", "u2"], ["u2", "u3"], ["u3", "u1"], ["t1", "u1"], ["t2", "u2"], ["t3", "u3"]]; return C("prism", ...e.map(([a, b], i) => R(`R${i}`, a, b))); }

function scramble(c: Circuit, seed: number): Circuit { let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const names = new Map<string, string>(); const rn = (n: string) => (n === "0" ? "0" : names.get(n) ?? (names.set(n, `z${Math.floor(rnd() * 1e6)}_${names.size}`), names.get(n)!));
  const cs = c.components.map((k) => ({ ...k, id: "x" + k.id, nodes: (k.kind === "R" && rnd() < 0.5 ? [k.nodes[1], k.nodes[0]] : k.nodes).map(rn) as [string, string] }));
  for (let i = cs.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [cs[i], cs[j]] = [cs[j], cs[i]]; } return { ...c, components: cs }; }
function perturbLast(c: Circuit): Circuit { const cs = [...c.components]; const k = cs[cs.length - 1]; cs[cs.length - 1] = { ...k, value: k.value! * 2 }; return { ...c, components: cs }; }
function splitOne(c: Circuit): Circuit { const cs = [...c.components]; const k = cs[cs.length - 1]; cs[cs.length - 1] = { ...k, nodes: [k.nodes[0], "fresh_node"] }; return { ...c, components: cs }; }

export const CASES: Array<[string, Circuit, Circuit, string]> = [];
for (const [name, c] of [["ladder40", ladder(40)], ["grid5", grid(5)], ["grid7", grid(7)], ["K6", complete(6)], ["K8", complete(8)], ["cube", cube()], ["parallel30", parallel(30)]] as Array<[string, Circuit]>) {
  CASES.push([`${name} scrambled`, scramble(c, 7), c, "match"]);
  CASES.push([`${name} one value x2`, scramble(perturbLast(c), 7), c, "mismatch"]);
  CASES.push([`${name} split node`, scramble(splitOne(c), 7), c, "mismatch"]);
}
CASES.push(["K3,3 vs prism", k33(), prism(), "mismatch"]);
CASES.push(["prism vs K3,3", prism(), k33(), "mismatch"]);

if (process.argv[1]?.endsWith("match-perf.ts")) {
  console.log("case | parts | expected | status | diffs | ms");
  for (const [name, cand, ref, want] of CASES) {
    const t0 = performance.now();
    const r = matchCircuits(cand, ref, { timeLimitMs: 2000 } as never);
    const ms = performance.now() - t0;
    console.log(`${name} | ${ref.components.length} | ${want} | ${r.status} | ${r.diffs.map((d) => d.code).join(",")} | ${ms.toFixed(1)}`);
  }
}
