// Spectral core prototype — authored by Claude (Anthropic), not by Kiro.
//
// PROPOSED graph-matching contract, implemented on Claude's own circuit model.
// It has NOT been checked against the real Task 3 recognition schema or the
// frozen benchmark circuits (neither was available). See docs/GRAPH_MATCHING_CONTRACT.md.
//
// Question answered: "is the candidate circuit (recognised + corrected) the same
// circuit as the reference?" — and if not, what is the smallest explanation.
//
// Equivalence:
//   * node names are arbitrary, except ground "0" must map to ground "0"
//   * component ids and order are irrelevant
//   * R, C, L are unpolarised (either orientation); V and I are polarised
//   * values compare with a relative tolerance supplied by the caller
//     (use the frozen kit's tolerance; the default here is a placeholder)

import { Circuit, Component, GROUND, Kind, Waveform } from "./model.ts";

export type DiffCode =
  | "VALUE_MISMATCH"
  | "POLARITY_REVERSED"
  | "KIND_MISMATCH"
  | "MISSING_WIRE"
  | "EXTRA_WIRE"
  | "MISSING_COMPONENT"
  | "EXTRA_COMPONENT"
  | "TOPOLOGY_MISMATCH"
  | "SEARCH_LIMIT"
  | "INTERNAL_VERIFY_FAILED";

export interface Diff {
  code: DiffCode;
  message: string;
  candidateIds?: string[];
  referenceIds?: string[];
  candidateNodes?: string[];
}

export interface MatchOptions {
  /** relative tolerance for values (placeholder default 0.01 — replace with the kit's) */
  relTol?: number;
  /** absolute tolerance used when a reference value is 0 */
  absTol?: number;
  /** pairs of candidate nodes the recogniser could not decide were joined (wire crossing vs junction) */
  ambiguousJunctions?: Array<[string, string]>;
  /** cap on search steps (node assignments) across the whole call (default 200 000) */
  maxSteps?: number;
  /** wall-clock limit for the whole call in ms (default 500) */
  timeLimitMs?: number;
  /** injectable clock for tests */
  now?: () => number;
}

/**
 * match        - proven identical (mapping found AND independently verified)
 * mismatch     - proven different (exhaustive search found no structural match, or the best
 *                structural match has value differences and the search was exhaustive)
 * ambiguous    - the verdict depends on how an uncertain junction is resolved: ask the user
 * inconclusive - the search budget ran out before a proof either way: NEVER grade on this
 */
export type MatchStatus = "match" | "mismatch" | "ambiguous" | "inconclusive";

export interface MatchResult {
  status: MatchStatus;
  /** candidate node -> reference node, when a structural match was found */
  nodeMap?: Record<string, string>;
  /** candidate component id -> reference component id */
  componentMap?: Record<string, string>;
  diffs: Diff[];
  /** for "ambiguous": which junction resolutions lead to a match */
  resolutions?: Array<{ joined: Array<[string, string]>; status: Exclude<MatchStatus, "ambiguous"> }>;
  /** search steps used (for performance auditing) */
  steps?: number;
}

const POLARISED: Record<Kind, boolean> = { R: false, C: false, L: false, V: true, I: true };
const DEFAULT_TOL = 0.01;

// ------------------------------------------------------------------ public

export function matchCircuits(candidate: Circuit, reference: Circuit, opts: MatchOptions = {}): MatchResult {
  const now = opts.now ?? (() => performance.now());
  const budget: Budget = { steps: 0, maxSteps: opts.maxSteps ?? 200_000, deadline: now() + (opts.timeLimitMs ?? 500), now, exhausted: false };
  const amb = opts.ambiguousJunctions ?? [];
  if (amb.length === 0) return { ...matchResolved(candidate, reference, opts, budget), steps: budget.steps };
  if (amb.length > 6) throw new RangeError("At most 6 ambiguous junctions are supported.");

  const results: Array<{ joined: Array<[string, string]>; r: MatchResult }> = [];
  for (let mask = 0; mask < 1 << amb.length; mask++) {
    const joined = amb.filter((_, i) => mask & (1 << i));
    results.push({ joined, r: matchResolved(joinNodes(candidate, joined), reference, opts, budget) });
  }
  const resolutions = results.map(({ joined, r }) => ({ joined, status: r.status as Exclude<MatchStatus, "ambiguous"> }));
  const n = (st: MatchStatus) => results.filter((x) => x.r.status === st).length;
  const steps = budget.steps;
  if (n("match") > 0 && n("mismatch") > 0) {
    return {
      status: "ambiguous", steps, resolutions,
      diffs: [{
        code: "TOPOLOGY_MISMATCH",
        message: `The result depends on whether ${amb.map(([a, b]) => `${a}–${b}`).join(", ")} ${amb.length > 1 ? "are" : "is"} connected. Ask the user to confirm.`,
        candidateNodes: amb.flat(),
      }],
    };
  }
  if (n("inconclusive") > 0) return { status: "inconclusive", steps, resolutions, diffs: [limitDiff()] };
  if (n("match") === results.length) return { ...results.find((x) => x.r.status === "match")!.r, resolutions, steps };
  return { ...results[0].r, resolutions, steps }; // all mismatch: report the literal drawing
}

function limitDiff(): Diff {
  return { code: "SEARCH_LIMIT", message: "The comparison hit its time or step limit before reaching a proof. No verdict should be given." };
}

/** Merge candidate nodes (used for wires and junction resolution). Ground wins as the surviving name. */
export function joinNodes(c: Circuit, pairs: Array<[string, string]>): Circuit {
  const parent = new Map<string, string>();
  const find = (x: string): string => { while (parent.has(x)) x = parent.get(x)!; return x; };
  for (const [a, b] of pairs) {
    const ra = find(a), rb = find(b);
    if (ra === rb) continue;
    if (rb === GROUND) parent.set(ra, rb); else parent.set(rb, ra);
  }
  return { ...c, components: c.components.map((k) => ({ ...k, nodes: [find(k.nodes[0]), find(k.nodes[1])] as [string, string] })) };
}

// ------------------------------------------------------------------ core

function matchResolved(cand: Circuit, ref: Circuit, opts: MatchOptions, budget: Budget): MatchResult {
  const { best, exhaustive } = bestIsomorphism(cand, ref, opts, budget);
  if (best) {
    if (best.valueDiffs.length === 0) {
      const problems = verifyMatch(cand, ref, best.nodeMap, best.compMap, opts);
      if (problems.length) return { status: "inconclusive", diffs: [{ code: "INTERNAL_VERIFY_FAILED", message: `Matcher produced a mapping that failed verification: ${problems.join("; ")}` }] };
      return { status: "match", nodeMap: best.nodeMap, componentMap: best.compMap, diffs: [] };
    }
    // a structural match with value differences is only a proven mismatch if no better mapping can exist
    if (!exhaustive) return { status: "inconclusive", diffs: [limitDiff()] };
    return { status: "mismatch", nodeMap: best.nodeMap, componentMap: best.compMap, diffs: best.valueDiffs };
  }
  if (!exhaustive) return { status: "inconclusive", diffs: [limitDiff()] };
  return { status: "mismatch", diffs: diagnose(cand, ref, opts, budget) };
}

interface Iso { nodeMap: Record<string, string>; compMap: Record<string, string>; valueDiffs: Diff[] }

function nodesOf(c: Circuit): string[] {
  const s = new Set<string>();
  for (const k of c.components) { s.add(k.nodes[0]); s.add(k.nodes[1]); }
  return [...s];
}

/** terminal label used for node signatures */
function term(k: Component, end: 0 | 1): string {
  return POLARISED[k.kind] ? `${k.kind}${end ? "-" : "+"}` : k.kind;
}

function edgeKey(kind: Kind, a: string, b: string): string {
  if (!POLARISED[kind] && b < a) [a, b] = [b, a];
  return `${kind}|${a}|${b}`;
}

interface Graph {
  nodes: string[];
  /** node -> list of [neighbour, edge label as seen from this node] */
  adj: Map<string, Array<[string, string]>>;
  selfLoops: Map<string, string[]>;
}

function graphOf(c: Circuit): Graph {
  const nodes = nodesOf(c);
  const adj = new Map<string, Array<[string, string]>>(nodes.map((n) => [n, []]));
  const selfLoops = new Map<string, string[]>(nodes.map((n) => [n, []]));
  for (const k of c.components) {
    const [a, b] = k.nodes;
    if (a === b) { selfLoops.get(a)!.push(k.kind); continue; }
    adj.get(a)!.push([b, term(k, 0)]);
    adj.get(b)!.push([a, term(k, 1)]);
  }
  return { nodes, adj, selfLoops };
}

/**
 * Joint 1-dimensional Weisfeiler–Lehman colour refinement on both graphs with a shared
 * palette. Isomorphic graphs always get identical colour histograms; different histograms
 * prove non-isomorphism. Ground is given a unique initial colour (it is pinned).
 */
function refine(g1: Graph, g2: Graph): { c1: Map<string, number>; c2: Map<string, number>; sameHistogram: boolean } {
  const palette = new Map<string, number>();
  const id = (s: string) => palette.get(s) ?? (palette.set(s, palette.size), palette.size - 1);
  const init = (g: Graph) => new Map(g.nodes.map((n) => [n, id(`${n === GROUND ? "G" : "n"}|${g.adj.get(n)!.map((e) => e[1]).sort().join(",")}|${g.selfLoops.get(n)!.sort().join(",")}`)]));
  let c1 = init(g1), c2 = init(g2);
  const hist = (c: Map<string, number>) => [...c.values()].sort((a, b) => a - b).join(",");
  for (let round = 0; round < g1.nodes.length + 1; round++) {
    if (hist(c1) !== hist(c2)) return { c1, c2, sameHistogram: false };
    const step = (g: Graph, c: Map<string, number>) =>
      new Map(g.nodes.map((n) => [n, id(`${c.get(n)}|${g.adj.get(n)!.map(([m, l]) => `${l}:${c.get(m)}`).sort().join(",")}`)]));
    const n1 = step(g1, c1), n2 = step(g2, c2);
    const classes = (c: Map<string, number>) => new Set(c.values()).size;
    const stable = classes(n1) === classes(c1) && classes(n2) === classes(c2);
    c1 = n1; c2 = n2;
    if (stable) break;
  }
  return { c1, c2, sameHistogram: hist(c1) === hist(c2) };
}

interface Budget { steps: number; maxSteps: number; deadline: number; now: () => number; exhausted: boolean }

function spend(b: Budget): boolean {
  b.steps++;
  if (b.steps > b.maxSteps || ((b.steps & 255) === 0 && b.now() > b.deadline)) b.exhausted = true;
  return !b.exhausted;
}

interface IsoSearch { best: Iso | null; exhaustive: boolean }

function bestIsomorphism(cand: Circuit, ref: Circuit, opts: MatchOptions, budget: Budget): IsoSearch {
  const none: IsoSearch = { best: null, exhaustive: true };
  if (cand.components.length !== ref.components.length) return none;
  const gc = graphOf(cand), gr = graphOf(ref);
  if (gc.nodes.length !== gr.nodes.length) return none;
  if (gc.nodes.includes(GROUND) !== gr.nodes.includes(GROUND)) return none;
  const { c1, c2, sameHistogram } = refine(gc, gr);
  if (!sameHistogram) return none;

  const refEdges = new Map<string, Component[]>();
  for (const k of ref.components) {
    const key = edgeKey(k.kind, k.nodes[0], k.nodes[1]);
    (refEdges.get(key) ?? refEdges.set(key, []).get(key)!).push(k);
  }

  // search order: start at ground (or the rarest colour); then always the unmapped node with the
  // most already-ordered neighbours, so each new node is constrained by an existing assignment
  const classSize = new Map<number, number>();
  for (const v of c1.values()) classSize.set(v, (classSize.get(v) ?? 0) + 1);
  const order: string[] = [];
  const inOrder = new Set<string>();
  const remainingNodes = new Set(gc.nodes);
  while (remainingNodes.size) {
    let pick: string | null = null, pickScore = -Infinity;
    for (const n of remainingNodes) {
      const linked = gc.adj.get(n)!.filter(([m]) => inOrder.has(m)).length;
      const score = (n === GROUND ? 1e9 : 0) + linked * 1000 - classSize.get(c1.get(n)!)!;
      if (score > pickScore) { pickScore = score; pick = n; }
    }
    order.push(pick!); inOrder.add(pick!); remainingNodes.delete(pick!);
  }

  const pos = new Map(order.map((n, i) => [n, i]));
  const closing = new Map<string, Component[]>();
  for (const k of cand.components) {
    const last = pos.get(k.nodes[0])! >= pos.get(k.nodes[1])! ? k.nodes[0] : k.nodes[1];
    (closing.get(last) ?? closing.set(last, []).get(last)!).push(k);
  }
  const byColour = new Map<number, string[]>();
  for (const [n, col] of c2) (byColour.get(col) ?? byColour.set(col, []).get(col)!).push(n);

  const map = new Map<string, string>();
  const used = new Set<string>();
  const remaining = new Map([...refEdges].map(([k, v]) => [k, v.length]));
  let best: Iso | null = null;

  const rec = (i: number): boolean => {
    if (!spend(budget)) return true; // unwind
    if (i === order.length) {
      const iso = assignComponents(cand, refEdges, map, opts);
      if (!best || iso.valueDiffs.length < best.valueDiffs.length) best = iso;
      return best.valueDiffs.length === 0;
    }
    const n = order[i];
    let candidates: string[];
    if (n === GROUND) candidates = [GROUND];
    else {
      const anchor = gc.adj.get(n)!.find(([m]) => map.has(m));
      const sameCol = byColour.get(c1.get(n)!) ?? [];
      candidates = anchor
        ? [...new Set(gr.adj.get(map.get(anchor[0])!)!.map(([r]) => r))].filter((r) => c2.get(r) === c1.get(n))
        : sameCol;
    }
    for (const r of candidates) {
      if (used.has(r) || r === GROUND && n !== GROUND) continue;
      map.set(n, r); used.add(r);
      const taken: string[] = [];
      let ok = true;
      for (const k of closing.get(n) ?? []) {
        const key = edgeKey(k.kind, map.get(k.nodes[0])!, map.get(k.nodes[1])!);
        const left = remaining.get(key) ?? 0;
        if (left <= 0) { ok = false; break; }
        remaining.set(key, left - 1); taken.push(key);
      }
      const stop = ok && rec(i + 1);
      for (const key of taken) remaining.set(key, remaining.get(key)! + 1);
      map.delete(n); used.delete(r);
      if (stop) return true;
    }
    return false;
  };
  rec(0);
  return { best, exhaustive: !budget.exhausted };
}

/** Independent check of a reported match: every candidate part maps 1:1 to a reference part of the
 *  same kind, on the mapped nodes (orientation respected for V/I), with a value inside tolerance. */
export function verifyMatch(cand: Circuit, ref: Circuit, nodeMap: Record<string, string>, compMap: Record<string, string>, opts: MatchOptions = {}): string[] {
  const errs: string[] = [];
  const refById = new Map(ref.components.map((k) => [k.id, k]));
  const imgNodes = new Set(Object.values(nodeMap));
  if (imgNodes.size !== Object.keys(nodeMap).length) errs.push("node map is not injective");
  if (cand.components.length !== ref.components.length) errs.push("part counts differ");
  if ((nodeMap[GROUND] ?? GROUND) !== GROUND && GROUND in nodeMap) errs.push("ground not mapped to ground");
  const usedRefs = new Set<string>();
  for (const k of cand.components) {
    const r = refById.get(compMap[k.id]);
    if (!r) { errs.push(`${k.id} unmapped`); continue; }
    if (usedRefs.has(r.id)) errs.push(`${r.id} used twice`);
    usedRefs.add(r.id);
    if (r.kind !== k.kind) errs.push(`${k.id} kind ${k.kind} vs ${r.kind}`);
    const a = nodeMap[k.nodes[0]], b = nodeMap[k.nodes[1]];
    const same = a === r.nodes[0] && b === r.nodes[1];
    const swapped = a === r.nodes[1] && b === r.nodes[0];
    if (!(same || (!POLARISED[k.kind] && swapped))) errs.push(`${k.id} endpoints/orientation differ from ${r.id}`);
    if (!sameValue(k, r, opts)) errs.push(`${k.id} value differs from ${r.id}`);
  }
  return errs;
}

/** Given a node mapping, pair components inside each (kind, endpoints) group by sorted value. */
function assignComponents(cand: Circuit, refEdges: Map<string, Component[]>, map: Map<string, string>, opts: MatchOptions): Iso {
  const groups = new Map<string, Component[]>();
  for (const k of cand.components) {
    const key = edgeKey(k.kind, map.get(k.nodes[0])!, map.get(k.nodes[1])!);
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(k);
  }
  const compMap: Record<string, string> = {};
  const valueDiffs: Diff[] = [];
  for (const [key, cs] of groups) {
    const rs = refEdges.get(key)!;
    // maximum bipartite matching of value-compatible pairs (Kuhn), so one changed
    // part among parallel duplicates yields exactly one diff
    const ok = cs.map((c) => rs.map((r) => sameValue(c, r, opts)));
    const refOf = new Array<number>(rs.length).fill(-1);
    const tryAssign = (i: number, seen: boolean[]): boolean => {
      for (let j = 0; j < rs.length; j++) {
        if (!ok[i][j] || seen[j]) continue;
        seen[j] = true;
        if (refOf[j] < 0 || tryAssign(refOf[j], seen)) { refOf[j] = i; return true; }
      }
      return false;
    };
    for (let i = 0; i < cs.length; i++) tryAssign(i, new Array(rs.length).fill(false));
    const candOf = new Array<number>(cs.length).fill(-1);
    refOf.forEach((i, j) => { if (i >= 0) candOf[i] = j; });
    const freeRefs = rs.map((_, j) => j).filter((j) => refOf[j] < 0);
    cs.forEach((c, i) => {
      const j = candOf[i] >= 0 ? candOf[i] : freeRefs.shift()!;
      const r = rs[j];
      compMap[c.id] = r.id;
      if (candOf[i] < 0) {
        valueDiffs.push({
          code: "VALUE_MISMATCH",
          message: `${c.id} is ${describe(c)}; the reference ${r.id} is ${describe(r)}.`,
          candidateIds: [c.id], referenceIds: [r.id],
        });
      }
    });
  }
  return { nodeMap: Object.fromEntries(map), compMap, valueDiffs };
}

function scalar(c: Component): number {
  if (c.value !== undefined) return c.value;
  const w = c.wave;
  if (!w) return 0;
  return w.type === "dc" ? w.value : w.type === "pulse" ? w.v2 : w.va;
}

function close(a: number, b: number, opts: MatchOptions): boolean {
  const rel = opts.relTol ?? DEFAULT_TOL, abs = opts.absTol ?? 1e-12;
  return Math.abs(a - b) <= Math.max(abs, rel * Math.abs(b));
}

function sameWave(a: Waveform, b: Waveform, opts: MatchOptions): boolean {
  if (a.type !== b.type) return false;
  const av = a as unknown as Record<string, number>, bv = b as unknown as Record<string, number>;
  return Object.keys(av).filter((k) => k !== "type").every((k) => close(av[k], bv[k], opts));
}

function sameValue(c: Component, r: Component, opts: MatchOptions): boolean {
  if (c.kind === "V" || c.kind === "I") return !!c.wave && !!r.wave && sameWave(c.wave, r.wave, opts);
  return c.value !== undefined && r.value !== undefined && close(c.value, r.value, opts);
}

function describe(c: Component): string {
  if (c.value !== undefined) return String(c.value);
  return c.wave ? JSON.stringify(c.wave) : "unset";
}

// ------------------------------------------------------------------ diagnosis (single-edit search)

function diagnose(cand: Circuit, ref: Circuit, opts: MatchOptions, budget: Budget): Diff[] {
  const structurallyEqual = (a: Circuit, b: Circuit, _o: MatchOptions): Iso | null =>
    budget.exhausted ? null : bestIsomorphism(a, b, opts, budget).best;
  const found = diagnoseWith(cand, ref, opts, structurallyEqual);
  if (budget.exhausted && found[0]?.code === "TOPOLOGY_MISMATCH")
    return [{ code: "TOPOLOGY_MISMATCH", message: "The circuits differ. Diagnosis stopped at the search limit, so the exact cause is not named." }];
  return found;
}

function diagnoseWith(cand: Circuit, ref: Circuit, opts: MatchOptions, structurallyEqual: (a: Circuit, b: Circuit, o: MatchOptions) => Iso | null): Diff[] {
  const cc = cand.components, rc = ref.components;

  // polarity: flip one polarised candidate source
  for (const k of cc) {
    if (!POLARISED[k.kind]) continue;
    const flipped = withComponent(cand, { ...k, nodes: [k.nodes[1], k.nodes[0]] });
    if (structurallyEqual(flipped, ref, opts))
      return [{ code: "POLARITY_REVERSED", message: `${k.id} is connected the wrong way round.`, candidateIds: [k.id] }];
  }

  // kind: change one candidate component's kind
  for (const k of cc) {
    for (const kind of ["R", "C", "L", "V", "I"] as Kind[]) {
      if (kind === k.kind) continue;
      const twin = rc.find((r) => r.kind === kind);
      if (!twin) continue;
      const swapped = withComponent(cand, { ...k, kind, value: twin.value, wave: twin.wave });
      if (structurallyEqual(swapped, ref, opts))
        return [{ code: "KIND_MISMATCH", message: `${k.id} looks like a ${name(kind)} in the reference, not a ${name(k.kind)}.`, candidateIds: [k.id] }];
    }
  }

  // missing wire: joining two candidate nodes makes it match
  const cn = nodesOf(cand);
  if (cn.length === nodesOf(ref).length + 1) {
    for (let i = 0; i < cn.length; i++) for (let j = i + 1; j < cn.length; j++) {
      if (structurallyEqual(joinNodes(cand, [[cn[i], cn[j]]]), ref, opts))
        return [{ code: "MISSING_WIRE", message: `Nodes ${cn[i]} and ${cn[j]} should be connected.`, candidateNodes: [cn[i], cn[j]] }];
    }
  }

  // extra wire: joining two reference nodes makes the reference look like the candidate
  const rn = nodesOf(ref);
  if (rn.length === cn.length + 1) {
    for (let i = 0; i < rn.length; i++) for (let j = i + 1; j < rn.length; j++) {
      const iso = structurallyEqual(cand, joinNodes(ref, [[rn[i], rn[j]]]), opts);
      if (iso) {
        const merged = Object.entries(iso.nodeMap).find(([, r]) => r === rn[i] || r === rn[j])?.[0];
        return [{ code: "EXTRA_WIRE", message: `Node ${merged} joins two points that are separate in the reference (an extra wire or a short).`, candidateNodes: merged ? [merged] : [] }];
      }
    }
  }

  // missing component: removing one reference component makes it match
  // (when several removals fit, e.g. parallel duplicates, prefer the one leaving the fewest value diffs)
  const bestRemoval = <T extends Component>(list: T[], test: (k: T) => Iso | null): T | null => {
    let pick: T | null = null, score = Infinity;
    for (const k of list) { const iso = test(k); if (iso && iso.valueDiffs.length < score) { pick = k; score = iso.valueDiffs.length; } }
    return pick;
  };
  if (cc.length === rc.length - 1) {
    const r = bestRemoval(rc, (r) => structurallyEqual(cand, without(ref, r.id), opts));
    if (r) return [{ code: "MISSING_COMPONENT", message: `A ${name(r.kind)} (reference ${r.id}) is missing.`, referenceIds: [r.id] }];
  }
  if (cc.length === rc.length + 1) {
    const k = bestRemoval(cc, (k) => structurallyEqual(without(cand, k.id), ref, opts));
    if (k) return [{ code: "EXTRA_COMPONENT", message: `${k.id} is not in the reference circuit.`, candidateIds: [k.id] }];
  }
  return [{ code: "TOPOLOGY_MISMATCH", message: "The circuits differ by more than one wire, part or orientation." }];
}

function withComponent(c: Circuit, k: Component): Circuit {
  return { ...c, components: c.components.map((x) => (x.id === k.id ? k : x)) };
}
function without(c: Circuit, id: string): Circuit {
  return { ...c, components: c.components.filter((x) => x.id !== id) };
}
function name(k: Kind): string {
  return { R: "resistor", C: "capacitor", L: "inductor", V: "voltage source", I: "current source" }[k];
}
