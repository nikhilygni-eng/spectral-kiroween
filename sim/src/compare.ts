// Spectral — cross-check the preview solver against native ngspice. Authored by Claude, not by Kiro.
import { solve, type SolveResult } from "../../core/src/solver.ts";
import type { Analysis, Circuit } from "../../core/src/model.ts";
import { simulateNative, type NativeResult, type NativeOptions } from "./ngspice.ts";

export interface Comparison {
  ok: boolean;
  engines: { preview: boolean; ngspice: boolean; ngspiceVersion?: string };
  /** largest difference relative to the circuit's voltage scale (max |v| over all nodes and times) */
  maxRelDiff: number;
  maxAbsDiffV: number;
  worstNode?: string;
  agrees: boolean;
  tolerance: number;
  native: NativeResult;
  preview: SolveResult;
  note: string;
}

/** Linear interpolation of (xs, ys) at x (xs ascending). */
export function interp(xs: number[], ys: number[], x: number): number {
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
  let lo = 0, hi = xs.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= x) lo = m; else hi = m; }
  const f = (x - xs[lo]) / (xs[hi] - xs[lo] || 1);
  return ys[lo] + f * (ys[hi] - ys[lo]);
}

/**
 * op: tolerance 1e-6 (both are exact linear solves); tran: default 1 % of the voltage scale,
 * because the preview uses fixed-step backward Euler and ngspice uses adaptive trapezoidal.
 */
export async function compareEngines(c: Circuit, a: Analysis, opts: NativeOptions & { tolerance?: number } = {}): Promise<Comparison> {
  const preview = solve(c, a, { timeoutMs: 3000 });
  const native = await simulateNative(c, a, opts);
  const tol = opts.tolerance ?? (a.type === "op" ? 1e-6 : 0.01);
  const base = { engines: { preview: preview.ok, ngspice: native.ok, ngspiceVersion: native.ok ? native.version : undefined }, tolerance: tol, native, preview };
  if (!preview.ok || !native.ok) return { ...base, ok: false, maxRelDiff: NaN, maxAbsDiffV: NaN, agrees: false, note: `cannot compare: preview ${preview.ok ? "ok" : preview.error.code}, ngspice ${native.ok ? "ok" : native.error.code}` };
  let maxAbs = 0, scale = 0, worst: string | undefined;
  if (a.type === "op" && preview.type === "op") {
    for (const [n, v] of Object.entries(preview.voltages)) {
      const nv = native.voltages[n] as number;
      scale = Math.max(scale, Math.abs(v), Math.abs(nv));
      const d = Math.abs(v - nv);
      if (d > maxAbs) { maxAbs = d; worst = n; }
    }
  } else if (preview.type === "tran") {
    const T = native.time!;
    for (const [n, vs] of Object.entries(preview.voltages)) {
      const nv = native.voltages[n] as number[];
      preview.time.forEach((t, i) => {
        const x = interp(T, nv, t);
        scale = Math.max(scale, Math.abs(vs[i]), Math.abs(x));
        const d = Math.abs(vs[i] - x);
        if (d > maxAbs) { maxAbs = d; worst = n; }
      });
    }
  }
  const rel = maxAbs / Math.max(scale, 1e-12);
  const agrees = rel <= tol;
  return { ...base, ok: true, maxRelDiff: rel, maxAbsDiffV: maxAbs, worstNode: worst, agrees, note: `${native.version}: max difference ${(rel * 100).toPrecision(2)} % of ${scale.toPrecision(3)} V${agrees ? "" : ` (above ${tol * 100} % tolerance)`}` };
}
