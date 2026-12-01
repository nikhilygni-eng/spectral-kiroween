// Spectral core prototype — authored by Claude (Anthropic), not by Kiro.
//
// The ONLY place an answer verdict is decided. Design rule: any doubt -> "withheld".
// A verdict ("correct" / "close" / "incorrect") requires ALL of:
//   valid circuit, no unconfirmed readings, no unresolved ambiguous junctions, no unsupported
//   parts, acknowledged warnings, successful simulation, an available measurement, numerical
//   stability (transient re-solved at half step agrees), an allowed engine, and — when the
//   caller supplies one — a proven graph match.

import { Analysis, Circuit } from "./model.ts";
import { solve, SolveResult } from "./solver.ts";
import { hasErrors, Issue, validate } from "./validate.ts";
import type { MatchStatus } from "./match.ts";

export type Engine = "preview" | "ngspice";

export type Measure =
  | { kind: "op-voltage"; node: string }
  | { kind: "op-current"; component: string }
  | { kind: "tran-voltage-at"; node: string; t: number };

export type WithheldCode =
  | "CIRCUIT_INVALID"
  | "UNCONFIRMED_PARTS"
  | "AMBIGUOUS_JUNCTIONS"
  | "UNSUPPORTED_PARTS"
  | "UNACKNOWLEDGED_WARNINGS"
  | "SIMULATION_FAILED"
  | "MEASUREMENT_UNAVAILABLE"
  | "NUMERICAL_UNCERTAINTY"
  | "ENGINE_NOT_ALLOWED"
  | "MATCH_NOT_PROVEN"
  | "RECOGNITION_UNCERTAIN"
  | "ENGINE_DISAGREEMENT"
  | "ENGINE_CHECK_STALE"
  | "ENGINE_CHECK_MISSING";

/**
 * V6: result of cross-checking the preview solver against a second engine (native ngspice).
 * `key` must be `simulationKey(circuit, analysis)` of the exact inputs that were cross-checked;
 * a check for any other inputs is stale and can neither permit nor block a verdict on its own.
 */
export interface EngineCheck {
  key: string;
  status: "agree" | "disagree" | "failed";
  engine?: string;          // e.g. "ngspice 42"
  maxRelDiff?: number | null;
  detail?: string;
}

/**
 * Stable fingerprint of everything that determines a simulation result: parts (id, kind, nodes,
 * value, waveform) in order, plus the analysis. Any edit changes the key. (FNV-1a, 2×32-bit.)
 */
export function simulationKey(c: Circuit, a: Analysis): string {
  const canon = JSON.stringify([
    c.components.map((x) => [x.id, x.kind, x.nodes, x.value ?? null, x.wave ? canonWave(x.wave) : null]),
    a.type === "op" ? ["op"] : ["tran", a.step, a.stop],
  ]);
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ canon.length;
  for (let i = 0; i < canon.length; i++) {
    const ch = canon.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ ch, 0x5bd1e995) >>> 0;
  }
  return `sk1-${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}
function canonWave(w: object): unknown {
  return Object.keys(w).sort().map((k) => [k, (w as Record<string, unknown>)[k]]);
}

export interface WithheldReason { code: WithheldCode; message: string; ids?: string[] }

export type Verdict =
  | { kind: "correct" | "close" | "incorrect"; given: number; reference: number; relError: number; engine: Engine; message: string }
  | { kind: "withheld"; reasons: WithheldReason[]; engine: Engine }
  | { kind: "invalid_input"; message: string };

export interface GradeInput {
  circuit: Circuit;
  analysis: Analysis;
  measure: Measure;
  unit: "V" | "A";
  answer: string;
  engine?: Engine; // only "preview" exists in this package
  requireEngine?: Engine | "any";
  unconfirmed?: string[];
  ambiguousJunctions?: Array<[string, string]>;
  unsupported?: Array<{ id: string; kind: string }>;
  /** user has seen and accepted validation warnings (e.g. a dangling wire end) */
  warningsAcknowledged?: boolean;
  /** V4: doubts reported by recognition that aren't tied to one part (e.g. two reads disagree on wiring) */
  recognitionDoubts?: string[];
  /** V4: the user has reviewed those doubts */
  recognitionDoubtsAcknowledged?: boolean;
  /** V6: cross-check of the preview against native ngspice for THESE inputs (see simulationKey) */
  engineCheck?: EngineCheck;
  /** V6: withhold unless a current, agreeing engineCheck is present (set when a second engine is available) */
  requireEngineAgreement?: boolean;
  /** when grading against a reference circuit: the matcher's status */
  matchStatus?: MatchStatus;
  /** relative bands; defaults are placeholders, use the course's or kit's values */
  tolerance?: { correct?: number; close?: number; abs?: number };
}

// ---------------------------------------------------------------- answer parsing

const SI: Record<string, number> = { p: 1e-12, n: 1e-9, u: 1e-6, "µ": 1e-6, "μ": 1e-6, m: 1e-3, "": 1, k: 1e3, M: 1e6 };

/**
 * Parse a student's answer. Human SI rules (NOT SPICE): "m" = milli, "M" = mega, case-sensitive.
 * Accepts "3.9", "3.9V", "3.9 V", "3900 mV", "-1.2e-3 A", unicode minus. Rejects unit mismatches,
 * thousands separators and anything ambiguous.
 */
export function parseAnswer(text: string, unit: "V" | "A"): { ok: true; value: number } | { ok: false; message: string } {
  const t = text.trim().replace(/−/g, "-");
  if (!t) return { ok: false, message: "Enter a number." };
  if (/,/.test(t)) return { ok: false, message: "Use a dot for decimals and no thousands separators (e.g. 3.9 or 3900)." };
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*([pnuµμmkM]?)\s*([A-Za-zΩ]*)$/.exec(t);
  if (!m) return { ok: false, message: `Couldn't read “${text.trim()}”. Try something like 3.9 or 3900 m${unit}.` };
  const [, num, prefix, u] = m;
  if (u && u !== unit) {
    // "3.9m" without unit is fine; "3.9 mA" for a voltage is not
    return { ok: false, message: `The question asks for ${unit === "V" ? "volts" : "amps"} (${unit}), not “${u}”.` };
  }
  const value = Number(num) * SI[prefix];
  if (!Number.isFinite(value)) return { ok: false, message: "That number is out of range." };
  return { ok: true, value };
}

// ---------------------------------------------------------------- measurement

function measureFrom(r: SolveResult, m: Measure): number | null {
  if (!r.ok) return null;
  if (m.kind === "op-voltage") return r.type === "op" ? r.voltages[m.node] ?? null : null;
  if (m.kind === "op-current") return r.type === "op" ? r.currents[m.component] ?? null : null;
  if (r.type !== "tran") return null;
  const v = r.voltages[m.node];
  if (!v) return null;
  const T = r.time;
  if (m.t < 0 || m.t > T[T.length - 1] + 1e-15) return null;
  // linear interpolation between samples
  let i = T.findIndex((x) => x >= m.t);
  if (i <= 0) return v[0];
  const f = (m.t - T[i - 1]) / (T[i] - T[i - 1]);
  return v[i - 1] + f * (v[i] - v[i - 1]);
}

// ---------------------------------------------------------------- grading

export function gradeAnswer(g: GradeInput): Verdict {
  const engine = g.engine ?? "preview";
  const parsed = parseAnswer(g.answer, g.unit);
  if (!parsed.ok) return { kind: "invalid_input", message: parsed.message };

  const reasons: WithheldReason[] = [];
  const issues: Issue[] = validate(g.circuit);
  if (hasErrors(issues)) reasons.push({ code: "CIRCUIT_INVALID", message: "The circuit has electrical errors.", ids: issues.filter((i) => i.severity === "error").flatMap((i) => i.componentIds) });
  const warnings = issues.filter((i) => i.severity === "warning");
  if (warnings.length && !g.warningsAcknowledged) reasons.push({ code: "UNACKNOWLEDGED_WARNINGS", message: `Check ${warnings.length === 1 ? "this warning" : `these ${warnings.length} warnings`} first: ${warnings.map((w) => w.message).join(" ")}`, ids: warnings.flatMap((w) => w.componentIds) });
  if (g.unconfirmed?.length) reasons.push({ code: "UNCONFIRMED_PARTS", message: `Confirm ${g.unconfirmed.join(", ")} first; the answer may depend on ${g.unconfirmed.length > 1 ? "them" : "it"}.`, ids: g.unconfirmed });
  if (g.ambiguousJunctions?.length) reasons.push({ code: "AMBIGUOUS_JUNCTIONS", message: `Say whether ${g.ambiguousJunctions.map(([a, b]) => `${a}–${b}`).join(", ")} ${g.ambiguousJunctions.length > 1 ? "are" : "is"} connected.` });
  if (g.unsupported?.length) reasons.push({ code: "UNSUPPORTED_PARTS", message: `This circuit contains parts the checker can't simulate yet (${g.unsupported.map((u) => `${u.id}: ${u.kind}`).join(", ")}).`, ids: g.unsupported.map((u) => u.id) });
  if (g.recognitionDoubts?.length && !g.recognitionDoubtsAcknowledged) reasons.push({ code: "RECOGNITION_UNCERTAIN", message: `Recognition wasn't sure about: ${g.recognitionDoubts.join(" ")} Review and confirm first.` });
  if (g.matchStatus && g.matchStatus !== "match") reasons.push({ code: "MATCH_NOT_PROVEN", message: g.matchStatus === "mismatch" ? "This isn't the circuit the question is about." : `Couldn't confirm this is the question's circuit (${g.matchStatus}).` });
  const allowed = g.requireEngine ?? "any";
  if (allowed !== "any" && allowed !== engine) reasons.push({ code: "ENGINE_NOT_ALLOWED", message: `Final grading requires ${allowed}; only the ${engine} solver ran.` });

  // V6: engine cross-check gate. A stale check (other inputs) is never used, in either direction.
  const ec = g.engineCheck;
  const currentCheck = ec && ec.key === simulationKey(g.circuit, g.analysis) ? ec : undefined;
  if (currentCheck?.status === "disagree") {
    const d = currentCheck.maxRelDiff;
    reasons.push({ code: "ENGINE_DISAGREEMENT", message: `The two simulators disagree on this circuit (preview vs ${currentCheck.engine ?? "native SPICE"}${d != null && Number.isFinite(d) ? `, ${pct(d)} apart` : ""}), so neither number can be trusted yet.${currentCheck.detail ? " " + currentCheck.detail : ""}` });
  } else if (currentCheck?.status === "failed") {
    reasons.push({ code: "ENGINE_DISAGREEMENT", message: `${currentCheck.engine ?? "Native SPICE"} couldn't simulate this circuit${currentCheck.detail ? ` (${currentCheck.detail})` : ""}, so the preview result is unconfirmed.` });
  } else if (g.requireEngineAgreement && !currentCheck) {
    reasons.push(ec
      ? { code: "ENGINE_CHECK_STALE", message: "The circuit or analysis changed after the last ngspice cross-check. Run the cross-check again." }
      : { code: "ENGINE_CHECK_MISSING", message: "Cross-check this circuit with ngspice before grading." });
  }

  // only simulate when the circuit itself is valid (otherwise there is no reference to report)
  if (!reasons.some((r) => r.code === "CIRCUIT_INVALID")) {
    const r = solve(g.circuit, g.analysis, { timeoutMs: 1500 });
    if (!r.ok) reasons.push({ code: "SIMULATION_FAILED", message: `Simulation failed (${r.error.code}): ${r.error.message}` });
    else {
      const ref = measureFrom(r, g.measure);
      if (ref === null || !Number.isFinite(ref)) reasons.push({ code: "MEASUREMENT_UNAVAILABLE", message: "The asked quantity isn't available from this simulation (missing node or time outside the run)." });
      else if (g.analysis.type === "tran") {
        // step-halving check: backward Euler error is first order, so halving h roughly halves it
        const r2 = solve(g.circuit, { ...g.analysis, step: g.analysis.step / 2 }, { timeoutMs: 3000 });
        const ref2 = measureFrom(r2, g.measure);
        const tolC = g.tolerance?.correct ?? 0.02;
        const absT = g.tolerance?.abs ?? 1e-6;
        if (ref2 === null || Math.abs(ref2 - ref) > Math.max(absT, 0.25 * tolC * Math.abs(ref2)))
          reasons.push({ code: "NUMERICAL_UNCERTAINTY", message: "The simulation isn't converged enough at this time step to grade within tolerance (half-step result differs)." });
      }
      if (!reasons.length) {
        const v = judge(parsed.value, ref!, engine, g);
        if (currentCheck?.status === "agree" && v.kind !== "invalid_input" && v.kind !== "withheld")
          v.message += ` Cross-checked: ${currentCheck.engine ?? "native SPICE"} agrees.`;
        return v;
      }
    }
  }
  return { kind: "withheld", reasons, engine };
}

function judge(given: number, reference: number, engine: Engine, g: GradeInput): Verdict {
  const tolC = g.tolerance?.correct ?? 0.02, tolN = g.tolerance?.close ?? 0.1, abs = g.tolerance?.abs ?? 1e-6;
  const err = Math.abs(given - reference);
  const rel = err / Math.max(Math.abs(reference), abs);
  const ok = (band: number) => err <= Math.max(abs, band * Math.abs(reference));
  const unit = g.unit;
  if (ok(tolC)) return { kind: "correct", given, reference, relError: rel, engine, message: `Matches the ${engine} simulation (${fmt(reference)} ${unit}), within ${pct(tolC)}.` };
  if (ok(tolN)) return { kind: "close", given, reference, relError: rel, engine, message: `Close: ${pct(rel)} off the ${engine} simulation (${fmt(reference)} ${unit}).` };
  return { kind: "incorrect", given, reference, relError: rel, engine, message: `Doesn't match. The ${engine} simulation gives ${fmt(reference)} ${unit}.` };
}

const fmt = (x: number) => (Math.abs(x) >= 1e-3 && Math.abs(x) < 1e4 ? Number(x.toPrecision(3)).toString() : x.toExponential(2));
const pct = (x: number) => `${(x * 100).toFixed(x < 0.1 ? 1 : 0)}%`;
