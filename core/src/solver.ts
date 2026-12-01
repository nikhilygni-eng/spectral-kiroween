// Spectral core prototype — authored by Claude (Anthropic), not by Kiro.
//
// A small linear MNA (modified nodal analysis) solver for R, C, L, V, I.
// Purpose: instant "ghost probe" previews in the browser while the user edits,
// and an independent oracle for property tests. It is NOT a replacement for
// ngspice: no nonlinear devices, fixed-step backward Euler only.
// ngspice remains the source of truth for answer checking.
//
// Sign conventions follow SPICE so results can be compared with ngspice:
//   * node voltages are relative to ground "0"
//   * current(c) is the current flowing from nodes[0] to nodes[1] THROUGH c
//     (for V sources this equals ngspice's i(Vx); a source delivering power
//     therefore shows a negative current)
//   * power(c) = (v(a) - v(b)) * current(c), i.e. absorbed power

import { Analysis, Circuit, Component, GROUND, nodesOf, sourceValue } from "./model.ts";
import { hasErrors, Issue, validate } from "./validate.ts";

export type SolveErrorCode = "INVALID_CIRCUIT" | "SINGULAR" | "STEP_LIMIT" | "TIMEOUT" | "NON_FINITE" | "BAD_ANALYSIS";

export interface SolveError {
  code: SolveErrorCode;
  message: string;
  issues: Issue[];
}

export interface OpResult {
  ok: true;
  type: "op";
  voltages: Record<string, number>;
  currents: Record<string, number>;
  power: Record<string, number>;
  warnings: Issue[];
}

export interface TranResult {
  ok: true;
  type: "tran";
  time: number[];
  voltages: Record<string, number[]>;
  currents: Record<string, number[]>;
  warnings: Issue[];
}

export type SolveResult = OpResult | TranResult | { ok: false; error: SolveError };

export interface SolveOptions {
  /** maximum transient steps before refusing (default 200 000) */
  maxSteps?: number;
  /** wall-clock budget in ms (default 2000) */
  timeoutMs?: number;
  /** clock, injectable for tests */
  now?: () => number;
}

const fail = (code: SolveErrorCode, message: string, issues: Issue[] = []): SolveResult => ({ ok: false, error: { code, message, issues } });

export function solve(circuit: Circuit, analysis: Analysis, opts: SolveOptions = {}): SolveResult {
  const issues = validate(circuit);
  if (hasErrors(issues)) return fail("INVALID_CIRCUIT", "The circuit has errors that must be fixed before simulation.", issues);
  const warnings = issues.filter((i) => i.severity === "warning");

  if (analysis.type === "tran") circuit = withSpiceEdges(circuit, analysis.step);
  const sys = new System(circuit);
  if (analysis.type === "op") {
    const x = sys.solveDC(0);
    if (!x) return fail("SINGULAR", "The circuit equations have no unique solution (singular matrix).");
    if (!x.every(Number.isFinite)) return fail("NON_FINITE", "Solution contained non-finite values.");
    const voltages = sys.voltageMap(x);
    const currents: Record<string, number> = {};
    const power: Record<string, number> = {};
    for (const c of circuit.components) {
      const i = sys.currentDC(c, x);
      currents[c.id] = i;
      power[c.id] = (voltages[c.nodes[0]] - voltages[c.nodes[1]]) * i;
    }
    return { ok: true, type: "op", voltages, currents, power, warnings };
  }

  const { step: h, stop } = analysis;
  if (!(h > 0) || !(stop > 0) || !Number.isFinite(h) || !Number.isFinite(stop) || h > stop)
    return fail("BAD_ANALYSIS", `Invalid transient settings: step=${h}, stop=${stop}.`);
  const steps = Math.round(stop / h);
  const maxSteps = opts.maxSteps ?? 200_000;
  if (steps > maxSteps) return fail("STEP_LIMIT", `Transient needs ${steps} steps; the limit is ${maxSteps}. Increase the step or shorten the stop time.`);

  const now = opts.now ?? (() => Date.now());
  const deadline = now() + (opts.timeoutMs ?? 2000);

  let x = sys.solveDC(0);
  if (!x) return fail("SINGULAR", "Initial operating point is singular.");
  const lu = sys.factorTran(h);
  if (!lu) return fail("SINGULAR", "Transient system matrix is singular.");

  const nodes = nodesOf(circuit);
  const time: number[] = [0];
  const voltages: Record<string, number[]> = Object.fromEntries(nodes.map((n) => [n, [] as number[]]));
  const currents: Record<string, number[]> = Object.fromEntries(circuit.components.map((c) => [c.id, [] as number[]]));
  const record = (xs: number[], xPrev: number[] | null, t: number) => {
    const vm = sys.voltageMap(xs);
    for (const n of nodes) voltages[n].push(vm[n]);
    for (const c of circuit.components) currents[c.id].push(xPrev ? sys.currentTran(c, xs, xPrev, h, t) : sys.currentDC(c, xs, t));
  };
  record(x, null, 0);

  for (let k = 1; k <= steps; k++) {
    if ((k & 1023) === 0 && now() > deadline) return fail("TIMEOUT", `Simulation exceeded ${opts.timeoutMs ?? 2000} ms at t=${(k * h).toExponential(3)} s.`);
    const t = k * h;
    const rhs = sys.rhsTran(t, h, x);
    const xn = lu(rhs);
    if (!xn.every(Number.isFinite)) return fail("NON_FINITE", `Non-finite value at t=${t}.`);
    record(xn, x, t);
    time.push(t);
    x = xn;
  }
  return { ok: true, type: "tran", time, voltages, currents, warnings };
}

/** ngspice replaces a zero PULSE rise/fall time with TSTEP; mirror that so previews match. */
function withSpiceEdges(c: Circuit, step: number): Circuit {
  return {
    ...c,
    components: c.components.map((k) =>
      k.wave?.type === "pulse" && (k.wave.tr <= 0 || k.wave.tf <= 0)
        ? { ...k, wave: { ...k.wave, tr: k.wave.tr > 0 ? k.wave.tr : step, tf: k.wave.tf > 0 ? k.wave.tf : step } }
        : k,
    ),
  };
}

/** MNA bookkeeping. Unknown vector: [node voltages (non-ground)..., branch currents of V and L...]. */
class System {
  readonly nodeIdx = new Map<string, number>();
  readonly branchIdx = new Map<string, number>();
  readonly size: number;

  constructor(private c: Circuit) {
    let k = 0;
    for (const n of nodesOf(c)) if (n !== GROUND) this.nodeIdx.set(n, k++);
    for (const comp of c.components) if (comp.kind === "V" || comp.kind === "L") this.branchIdx.set(comp.id, k++);
    this.size = k;
  }

  private ni(n: string): number {
    return n === GROUND ? -1 : this.nodeIdx.get(n)!;
  }

  private zero(): { A: number[][]; b: number[] } {
    return { A: Array.from({ length: this.size }, () => new Array(this.size).fill(0)), b: new Array(this.size).fill(0) };
  }

  private stampG(A: number[][], a: number, b: number, g: number) {
    if (a >= 0) A[a][a] += g;
    if (b >= 0) A[b][b] += g;
    if (a >= 0 && b >= 0) { A[a][b] -= g; A[b][a] -= g; }
  }

  private stampBranch(A: number[][], a: number, b: number, k: number) {
    if (a >= 0) { A[a][k] += 1; A[k][a] += 1; }
    if (b >= 0) { A[b][k] -= 1; A[k][b] -= 1; }
  }

  /** DC: C open, L short. */
  solveDC(t: number): number[] | null {
    const { A, b } = this.zero();
    for (const comp of this.c.components) {
      const a = this.ni(comp.nodes[0]), bb = this.ni(comp.nodes[1]);
      switch (comp.kind) {
        case "R": this.stampG(A, a, bb, 1 / comp.value!); break;
        case "C": break;
        case "L": this.stampBranch(A, a, bb, this.branchIdx.get(comp.id)!); break;
        case "V": { const k = this.branchIdx.get(comp.id)!; this.stampBranch(A, a, bb, k); b[k] += sourceValue(comp.wave!, t); break; }
        case "I": { const i = sourceValue(comp.wave!, t); if (a >= 0) b[a] -= i; if (bb >= 0) b[bb] += i; break; }
      }
    }
    const f = luFactor(A);
    return f ? f(b) : null;
  }

  /** Backward Euler companion models; matrix is constant for fixed h, so factor once. */
  factorTran(h: number): ((b: number[]) => number[]) | null {
    const { A } = this.zero();
    for (const comp of this.c.components) {
      const a = this.ni(comp.nodes[0]), bb = this.ni(comp.nodes[1]);
      switch (comp.kind) {
        case "R": this.stampG(A, a, bb, 1 / comp.value!); break;
        case "C": this.stampG(A, a, bb, comp.value! / h); break;
        case "L": { const k = this.branchIdx.get(comp.id)!; this.stampBranch(A, a, bb, k); A[k][k] -= comp.value! / h; break; }
        case "V": this.stampBranch(A, a, bb, this.branchIdx.get(comp.id)!); break;
        case "I": break;
      }
    }
    return luFactor(A);
  }

  rhsTran(t: number, h: number, xPrev: number[]): number[] {
    const b = new Array(this.size).fill(0);
    for (const comp of this.c.components) {
      const a = this.ni(comp.nodes[0]), bb = this.ni(comp.nodes[1]);
      switch (comp.kind) {
        case "C": {
          const g = comp.value! / h;
          const vPrev = this.v(xPrev, a) - this.v(xPrev, bb);
          if (a >= 0) b[a] += g * vPrev;
          if (bb >= 0) b[bb] -= g * vPrev;
          break;
        }
        case "L": { const k = this.branchIdx.get(comp.id)!; b[k] -= (comp.value! / h) * xPrev[k]; break; }
        case "V": b[this.branchIdx.get(comp.id)!] += sourceValue(comp.wave!, t); break;
        case "I": { const i = sourceValue(comp.wave!, t); if (a >= 0) b[a] -= i; if (bb >= 0) b[bb] += i; break; }
        case "R": break;
      }
    }
    return b;
  }

  private v(x: number[], i: number): number {
    return i < 0 ? 0 : x[i];
  }

  voltageMap(x: number[]): Record<string, number> {
    const m: Record<string, number> = { [GROUND]: 0 };
    for (const [n, i] of this.nodeIdx) m[n] = x[i];
    return m;
  }

  private vab(comp: Component, x: number[]): number {
    return this.v(x, this.ni(comp.nodes[0])) - this.v(x, this.ni(comp.nodes[1]));
  }

  currentDC(comp: Component, x: number[], t = 0): number {
    switch (comp.kind) {
      case "R": return this.vab(comp, x) / comp.value!;
      case "C": return 0;
      case "L": case "V": return x[this.branchIdx.get(comp.id)!];
      case "I": return sourceValue(comp.wave!, t);
    }
  }

  currentTran(comp: Component, x: number[], xPrev: number[], h: number, t: number): number {
    if (comp.kind === "C") return (comp.value! / h) * (this.vab(comp, x) - this.vab(comp, xPrev));
    return this.currentDC(comp, x, t);
  }
}

/** LU decomposition with partial pivoting. Returns a solver, or null if singular. */
export function luFactor(Ain: number[][]): ((b: number[]) => number[]) | null {
  const n = Ain.length;
  const A = Ain.map((r) => r.slice());
  const perm = Array.from({ length: n }, (_, i) => i);
  let scale = 0;
  for (const r of A) for (const v of r) scale = Math.max(scale, Math.abs(v));
  const tol = (scale || 1) * 1e-13;
  for (let k = 0; k < n; k++) {
    let p = k, best = Math.abs(A[k][k]);
    for (let i = k + 1; i < n; i++) if (Math.abs(A[i][k]) > best) { best = Math.abs(A[i][k]); p = i; }
    if (best <= tol) return null;
    if (p !== k) { [A[p], A[k]] = [A[k], A[p]]; [perm[p], perm[k]] = [perm[k], perm[p]]; }
    for (let i = k + 1; i < n; i++) {
      const f = (A[i][k] /= A[k][k]);
      if (f !== 0) for (let j = k + 1; j < n; j++) A[i][j] -= f * A[k][j];
    }
  }
  return (b: number[]) => {
    const y = perm.map((i) => b[i]);
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) y[i] -= A[i][j] * y[j];
    for (let i = n - 1; i >= 0; i--) {
      for (let j = i + 1; j < n; j++) y[i] -= A[i][j] * y[j];
      y[i] /= A[i][i];
    }
    return y;
  };
}
