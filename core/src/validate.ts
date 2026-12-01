// Spectral core prototype — authored by Claude (Anthropic), not by Kiro.
//
// Electrical sanity checks run BEFORE netlist generation, so the user sees a
// specific, fixable message instead of ngspice's "singular matrix".

import { Circuit, Component, GROUND, nodesOf } from "./model.ts";

export type Severity = "error" | "warning";

export type IssueCode =
  | "EMPTY"
  | "DUPLICATE_ID"
  | "BAD_NAME"
  | "BAD_VALUE"
  | "SELF_LOOP"
  | "NO_GROUND"
  | "FLOATING_SUBCIRCUIT"
  | "NO_DC_PATH"
  | "VOLTAGE_LOOP"
  | "DANGLING_NODE";

export interface Issue {
  severity: Severity;
  code: IssueCode;
  message: string;
  componentIds: string[];
  nodes: string[];
}

export const NAME_RE = /^[A-Za-z0-9_]{1,64}$/;

export function validate(c: Circuit): Issue[] {
  const out: Issue[] = [];
  const add = (severity: Severity, code: IssueCode, message: string, componentIds: string[] = [], nodes: string[] = []) =>
    out.push({ severity, code, message, componentIds, nodes });

  if (c.components.length === 0) {
    add("error", "EMPTY", "The circuit has no components.");
    return out;
  }

  // ids and names
  const seen = new Map<string, number>();
  for (const comp of c.components) seen.set(comp.id, (seen.get(comp.id) ?? 0) + 1);
  for (const [id, n] of seen) if (n > 1) add("error", "DUPLICATE_ID", `Component id "${id}" is used ${n} times.`, [id]);

  for (const comp of c.components) {
    if (!NAME_RE.test(comp.id)) add("error", "BAD_NAME", `Component id "${String(comp.id).slice(0, 40)}" may only use letters, digits and _ (max 64).`, [comp.id]);
    for (const n of comp.nodes) {
      if (!NAME_RE.test(n)) add("error", "BAD_NAME", `Node name "${String(n).slice(0, 40)}" may only use letters, digits and _ (max 64).`, [comp.id], [n]);
    }
  }

  // values
  for (const comp of c.components) {
    if (comp.kind === "V" || comp.kind === "I") {
      if (!comp.wave) add("error", "BAD_VALUE", `${comp.id} has no source value.`, [comp.id]);
      else if (!waveFinite(comp)) add("error", "BAD_VALUE", `${comp.id} has an unknown source type or a missing/non-numeric source parameter.`, [comp.id]);
    } else {
      const v = comp.value;
      if (v === undefined || !Number.isFinite(v) || v <= 0)
        add("error", "BAD_VALUE", `${comp.id} needs a positive ${unitName(comp)} value (got ${v ?? "none"}).`, [comp.id]);
    }
  }

  // self loops
  for (const comp of c.components) {
    if (comp.nodes[0] === comp.nodes[1]) {
      const sev: Severity = comp.kind === "V" ? "error" : "warning";
      add(sev, "SELF_LOOP", `${comp.id} has both ends on node "${comp.nodes[0]}", so it does nothing${comp.kind === "V" ? " and shorts the source" : ""}.`, [comp.id], [comp.nodes[0]]);
    }
  }

  const nodes = nodesOf(c);
  if (!nodes.includes(GROUND)) {
    add("error", "NO_GROUND", "No ground node. Mark one node as ground (0) so voltages have a reference.");
    return out; // the remaining topology checks need a reference
  }

  // connectivity through any element
  const all = reach(c.components, () => true);
  const floating = nodes.filter((n) => !all.has(n));
  if (floating.length)
    add("error", "FLOATING_SUBCIRCUIT", `Nodes ${list(floating)} are not connected to the rest of the circuit. A wire may be missing.`, compsTouching(c, floating), floating);

  // DC path: R, L, V conduct at DC; C is open, I fixes current but not potential.
  const dc = reach(c.components, (k) => k.kind === "R" || k.kind === "L" || k.kind === "V");
  const noDc = nodes.filter((n) => all.has(n) && !dc.has(n));
  if (noDc.length)
    add("error", "NO_DC_PATH", `Nodes ${list(noDc)} have no DC path to ground (only capacitors or current sources reach them). SPICE cannot solve this.`, compsTouching(c, noDc), noDc);

  // loops made only of voltage sources and inductors (inductors are shorts at DC)
  const uf = new UnionFind();
  for (const comp of c.components) {
    if (comp.kind !== "V" && comp.kind !== "L") continue;
    const [a, b] = comp.nodes;
    if (a === b) continue; // reported as SELF_LOOP
    if (!uf.union(a, b)) add("error", "VOLTAGE_LOOP", `${comp.id} closes a loop of voltage sources${comp.kind === "L" ? " and inductors" : "/inductors"} with no resistance.`, [comp.id], [a, b]);
  }

  // dangling terminals: a non-ground node touched by exactly one terminal
  const degree = new Map<string, number>();
  for (const comp of c.components) for (const n of comp.nodes) degree.set(n, (degree.get(n) ?? 0) + 1);
  for (const [n, d] of degree) {
    if (n !== GROUND && d === 1)
      add("warning", "DANGLING_NODE", `Node "${n}" connects to only one terminal. Recognition may have missed a wire.`, compsTouching(c, [n]), [n]);
  }

  return out;
}

export function hasErrors(issues: Issue[]): boolean {
  return issues.some((i) => i.severity === "error");
}

/** Exact fields per waveform type. V6 fix: previously ANY string-valued field passed, so only the
 *  netlist number formatter stood between a crafted waveform and the SPICE text. */
const WAVE_FIELDS: Record<string, readonly string[]> = {
  dc: ["value"],
  pulse: ["v1", "v2", "td", "tr", "tf", "pw", "per"],
  sin: ["vo", "va", "freq", "td"],
};
function waveFinite(comp: Component): boolean {
  const w = comp.wave as unknown as Record<string, unknown>;
  if (!w || typeof w !== "object" || typeof w.type !== "string" || !Object.hasOwn(WAVE_FIELDS, w.type)) return false;
  const fields = WAVE_FIELDS[w.type];
  return fields.every((k) => typeof w[k] === "number" && Number.isFinite(w[k]))
    && Object.keys(w).every((k) => k === "type" || fields.includes(k));
}

function unitName(comp: Component): string {
  return comp.kind === "R" ? "resistance" : comp.kind === "C" ? "capacitance" : "inductance";
}

function reach(comps: Component[], conducts: (c: Component) => boolean): Set<string> {
  const adj = new Map<string, string[]>();
  for (const comp of comps) {
    if (!conducts(comp)) continue;
    const [a, b] = comp.nodes;
    (adj.get(a) ?? adj.set(a, []).get(a)!).push(b);
    (adj.get(b) ?? adj.set(b, []).get(b)!).push(a);
  }
  const seen = new Set<string>([GROUND]);
  const stack = [GROUND];
  while (stack.length) {
    const n = stack.pop()!;
    for (const m of adj.get(n) ?? []) if (!seen.has(m)) { seen.add(m); stack.push(m); }
  }
  return seen;
}

function compsTouching(c: Circuit, nodes: string[]): string[] {
  const s = new Set(nodes);
  return c.components.filter((k) => s.has(k.nodes[0]) || s.has(k.nodes[1])).map((k) => k.id);
}

function list(ns: string[]): string {
  return ns.map((n) => `"${n}"`).join(", ");
}

class UnionFind {
  private p = new Map<string, string>();
  find(x: string): string {
    if (!this.p.has(x)) this.p.set(x, x);
    let r = x;
    while (this.p.get(r) !== r) r = this.p.get(r)!;
    let y = x;
    while (this.p.get(y) !== r) { const nx = this.p.get(y)!; this.p.set(y, r); y = nx; }
    return r;
  }
  /** returns false if a and b were already connected */
  union(a: string, b: string): boolean {
    const ra = this.find(a), rb = this.find(b);
    if (ra === rb) return false;
    this.p.set(ra, rb);
    return true;
  }
}
