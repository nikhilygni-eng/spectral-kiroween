// Spectral native SPICE backend — runs the real ngspice binary. Authored by Claude (Anthropic), not by Kiro.
//
// NODE-ONLY (child_process). The browser uses the preview solver; the server exposes this via
// /api/simulate. ngspice is an independent engine (Berkeley SPICE lineage), so agreement with the
// preview solver is a genuine cross-check, not a self-comparison.
//
// Handles: missing binary, invalid circuits (validated before spawning), netlist errors, singular
// matrices / convergence failures (ngspice exits 0 on these, so output text is classified), hard
// timeouts (SIGKILL), output size limits, ngspice versions that do or don't honour wr_singlescale /
// wr_vecnames (ngspice 26 writes "<file>.data" with (scale,value) pairs; newer ones write <file>).

import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { toNetlist, NetlistError } from "../../core/src/netlist.ts";
import { nodesOf, GROUND, type Analysis, type Circuit } from "../../core/src/model.ts";
import { validate, hasErrors, type Issue } from "../../core/src/validate.ts";
import { spiceName } from "../../core/src/netlist.ts";

export type NativeErrorCode = "NOT_INSTALLED" | "INVALID_CIRCUIT" | "NETLIST_ERROR" | "SINGULAR" | "CONVERGENCE" | "TIMEOUT" | "OUTPUT_TOO_LARGE" | "NO_OUTPUT" | "NAME_COLLISION";

export interface NativeOk {
  ok: true;
  engine: "ngspice";
  version: string;
  type: "op" | "tran";
  /** op: single values; tran: arrays aligned with `time` */
  voltages: Record<string, number | number[]>;
  /** branch currents of V sources and inductors, SPICE sign convention (same as the preview solver) */
  branchCurrents: Record<string, number | number[]>;
  time?: number[];
  durationMs: number;
  warnings: string[];
}
export interface NativeErr { ok: false; engine: "ngspice"; error: { code: NativeErrorCode; message: string; issues?: Issue[]; log?: string } }
export type NativeResult = NativeOk | NativeErr;

export interface NativeOptions { bin?: string; timeoutMs?: number; maxOutputBytes?: number }

export const defaultBin = () => process.env.NGSPICE_BIN || "ngspice";

let versionCache: Map<string, string> = new Map();

/** "ngspice 26" style version string, or null if the binary can't be run. */
export async function ngspiceVersion(bin = defaultBin()): Promise<string | null> {
  if (versionCache.has(bin)) return versionCache.get(bin)!;
  const out = await run(bin, ["-v"], process.cwd(), 5000, 64 * 1024).catch(() => null);
  if (!out) return null;
  const text = out.stdout + out.stderr;
  // V6 fix: only something that identifies itself as ngspice counts (a wrapper whose exec failed
  // used to have its error line reported as the "version", making a broken engine look installed)
  if (!/\bngspice\b/i.test(text) || /not found|no such file|permission denied/i.test(text)) return null;
  const m = /ngspice[^\n]*?(?:revision|-)\s*([0-9]+(?:\.[0-9]+)*)/i.exec(text);
  const v = m ? `ngspice ${m[1]}` : "ngspice (unknown version)";
  versionCache.set(bin, v);
  return v;
}

/** Simulate a validated circuit with native ngspice. */
export async function simulateNative(circuit: Circuit, analysis: Analysis, opts: NativeOptions = {}): Promise<NativeResult> {
  const fail = (code: NativeErrorCode, message: string, extra: Partial<NativeErr["error"]> = {}): NativeErr => ({ ok: false, engine: "ngspice", error: { code, message, ...extra } });
  const issues = validate(circuit);
  if (hasErrors(issues)) return fail("INVALID_CIRCUIT", "The circuit has errors; not sending it to ngspice.", { issues });

  // ngspice lower-cases names: refuse circuits whose names collide case-insensitively
  const nodes = nodesOf(circuit).filter((n) => n !== GROUND);
  const lower = new Map<string, string>();
  for (const n of nodes) { const l = n.toLowerCase(); if (lower.has(l) && lower.get(l) !== n) return fail("NAME_COLLISION", `Nodes "${lower.get(l)}" and "${n}" differ only by case; SPICE can't tell them apart.`); lower.set(l, n); }

  let netlist: string;
  try { netlist = toNetlist(circuit, analysis); }
  catch (e) { return fail(e instanceof NetlistError ? "INVALID_CIRCUIT" : "NETLIST_ERROR", (e as Error).message, e instanceof NetlistError ? { issues: e.issues } : {}); }

  const branches = circuit.components.filter((c) => c.kind === "V" || c.kind === "L");
  const vecs = [...nodes.map((n) => `v(${n.toLowerCase()})`), ...branches.map((c) => `i(${spiceName(c).toLowerCase()})`)];
  const keys: Array<{ kind: "v" | "i"; name: string }> = [...nodes.map((n) => ({ kind: "v" as const, name: n })), ...branches.map((c) => ({ kind: "i" as const, name: c.id }))];
  const r = await runNetlistText(netlist, vecs, opts);
  if (!r.ok) return r;
  const voltages: NativeOk["voltages"] = { [GROUND]: analysis.type === "op" ? 0 : r.columns[0].map(() => 0) };
  const branchCurrents: NativeOk["branchCurrents"] = {};
  keys.forEach((k, j) => {
    const col = r.columns[j];
    const val = analysis.type === "op" ? col[col.length - 1] : col;
    if (k.kind === "v") voltages[k.name] = val; else branchCurrents[k.name] = val;
  });
  return { ok: true, engine: "ngspice", version: r.version, type: analysis.type, voltages, branchCurrents, time: analysis.type === "tran" ? r.scale : undefined, durationMs: r.durationMs, warnings: r.warnings };
}

/**
 * Run arbitrary netlist text (e.g. a frozen benchmark reference netlist) and return the requested
 * vectors. A .control block is injected before .end; the input text itself is never modified on disk.
 */
export async function runNetlistText(text: string, vectors: string[], opts: NativeOptions = {}):
  Promise<{ ok: true; version: string; scale: number[]; columns: number[][]; durationMs: number; warnings: string[] } | NativeErr> {
  const fail = (code: NativeErrorCode, message: string, log?: string): NativeErr => ({ ok: false, engine: "ngspice", error: { code, message, ...(log ? { log: log.slice(-2000) } : {}) } });
  const bin = opts.bin ?? defaultBin();
  const version = await ngspiceVersion(bin);
  if (!version) return fail("NOT_INSTALLED", `ngspice could not be started (NGSPICE_BIN=${bin}).`);
  if (!vectors.length) return fail("NETLIST_ERROR", "No vectors requested.");
  for (const v of vectors) if (!/^[vi]\([a-z0-9_#]+\)$/i.test(v)) return fail("NETLIST_ERROR", `Unsafe vector expression: ${v}`);

  const dir = mkdtempSync(join(tmpdir(), "spectral-ngspice-"));
  try {
    const lines = text.replace(/\r/g, "").split("\n");
    // never trust control blocks inside the input: drop any existing .control ... .endc
    const cleaned: string[] = [];
    let inControl = false;
    for (const l of lines) {
      if (/^\s*\.control\b/i.test(l)) { inControl = true; continue; }
      if (/^\s*\.endc\b/i.test(l)) { inControl = false; continue; }
      if (!inControl) cleaned.push(l);
    }
    const endIdx = cleaned.findIndex((l) => /^\s*\.end\s*$/i.test(l));
    const control = [".control", "set filetype=ascii", "set wr_singlescale", "set wr_vecnames", "run", `wrdata out.txt ${vectors.join(" ")}`, "quit", ".endc"];
    const final = endIdx >= 0 ? [...cleaned.slice(0, endIdx), ...control, ...cleaned.slice(endIdx)] : [...cleaned, ...control, ".end"];
    writeFileSync(join(dir, "circuit.cir"), final.join("\n") + "\n");
    const t0 = Date.now();
    let out;
    try { out = await run(bin, ["-b", "circuit.cir"], dir, opts.timeoutMs ?? 10_000, opts.maxOutputBytes ?? 4 * 1024 * 1024); }
    catch (e) {
      const m = (e as Error).message;
      if (m === "TIMEOUT") return fail("TIMEOUT", `ngspice took longer than ${opts.timeoutMs ?? 10_000} ms and was stopped.`);
      if (m === "OUTPUT_TOO_LARGE") return fail("OUTPUT_TOO_LARGE", "ngspice produced too much output.");
      return fail("NOT_INSTALLED", `ngspice could not be started: ${m}`);
    }
    const log = out.stdout + "\n" + out.stderr;
    const warnings = [...new Set(log.split("\n").filter((l) => /^\s*warning/i.test(l)).map((l) => l.trim().slice(0, 160)))].slice(0, 10);
    // classify failures from the log: ngspice usually exits 0 even when analysis fails
    // order matters: a failed analysis is followed by "no such vector" errors, which are only a symptom
    const analysisFailed = /timestep too small|doAnalyses:.*(aborted|failed|limit)|transient (op|operating point).*failed|gmin stepping failed|source stepping failed|iteration limit reached|simulation\(s\) aborted/i.test(log);
    if (analysisFailed) return /singular matrix/i.test(log)
      ? fail("SINGULAR", "ngspice found a singular matrix (e.g. a voltage-source loop or a floating node).", log)
      : fail("CONVERGENCE", "ngspice did not converge.", log);
    if (/unknown subckt|unknown device|unknown parameter|syntax error|unable to find definition|error on line|could not find/i.test(log)) return fail("NETLIST_ERROR", "ngspice rejected the netlist.", log);
    const file = [join(dir, "out.txt"), join(dir, "out.txt.data")].find(existsSync);
    if (!file) {
      if (/singular matrix/i.test(log)) return fail("SINGULAR", "ngspice found a singular matrix (e.g. a voltage-source loop or a floating node).", log);
      return fail("NO_OUTPUT", "ngspice produced no data.", log);
    }
    const parsed = parseWrdata(readFileSync(file, "utf8"), vectors.length);
    if (!parsed) return fail("NO_OUTPUT", "ngspice output could not be parsed.", log);
    if (/singular matrix/i.test(log) && parsed.columns.some((c) => c.some((v) => !Number.isFinite(v)))) return fail("SINGULAR", "ngspice found a singular matrix.", log);
    return { ok: true, version, ...parsed, durationMs: Date.now() - t0, warnings };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Parse ngspice wrdata ASCII: with/without a header, single scale column or (scale,value) pairs. */
export function parseWrdata(text: string, n: number): { scale: number[]; columns: number[][] } | null {
  const rows = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const data = rows.filter((l) => /^[-+0-9.]/.test(l)).map((l) => l.split(/\s+/).map(Number));
  if (!data.length || data.some((r) => r.some((v) => Number.isNaN(v)))) return null;
  const w = data[0].length;
  if (data.some((r) => r.length !== w)) return null;
  const scale: number[] = [], columns: number[][] = Array.from({ length: n }, () => []);
  if (w === 2 * n) { for (const r of data) { scale.push(r[0]); for (let j = 0; j < n; j++) columns[j].push(r[2 * j + 1]); } }
  else if (w === n + 1) { for (const r of data) { scale.push(r[0]); for (let j = 0; j < n; j++) columns[j].push(r[j + 1]); } }
  else if (w === n) { data.forEach((r, i) => { scale.push(i); for (let j = 0; j < n; j++) columns[j].push(r[j]); }); }
  else return null;
  return { scale, columns };
}

function run(bin: string, args: string[], cwd: string, timeoutMs: number, maxBytes: number): Promise<{ stdout: string; stderr: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    let stdout = "", stderr = "", bytes = 0, done = false;
    const child = spawn(bin, args, { cwd, stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH ?? "", HOME: cwd, LANG: "C" } });
    const finish = (f: () => void) => { if (!done) { done = true; clearTimeout(timer); f(); } };
    const timer = setTimeout(() => { child.kill("SIGKILL"); finish(() => reject(new Error("TIMEOUT"))); }, timeoutMs);
    const take = (s: "o" | "e") => (d: Buffer) => {
      bytes += d.length;
      if (bytes > maxBytes) { child.kill("SIGKILL"); finish(() => reject(new Error("OUTPUT_TOO_LARGE"))); return; }
      if (s === "o") stdout += d; else stderr += d;
    };
    child.stdout.on("data", take("o"));
    child.stderr.on("data", take("e"));
    child.on("error", (e) => finish(() => reject(e)));
    child.on("close", (code) => finish(() => resolve({ stdout, stderr, code })));
  });
}
