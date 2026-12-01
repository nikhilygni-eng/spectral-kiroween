// Spectral recognition adapter — authored by Claude (Anthropic), not by Kiro.
//
// Wraps ANY recognition provider (model, service, Task 3 code) behind one call with:
// input checks, a hard timeout, cancellation, schema validation, structured errors, and
// conversion into the core circuit model plus the doubt lists that the grader needs.
// No real recognition provider exists in this package; tests and the UI use mocks.

import type { Circuit, Component, Waveform } from "../../core/src/model.ts";
import { parseValueDetailed } from "../../core/src/units.ts";
import { type RecognitionResult, type SchemaIssue, type PartKind, SUPPORTED_KINDS, validateRecognition } from "./schema.ts";

export interface RecognitionImage { bytes: Uint8Array; mime: string }
export interface ProviderContext { signal: AbortSignal }
export interface RecognitionProvider {
  /** stable id shown in the UI, e.g. "mock-fixture" */
  id: string;
  /** may return a parsed object or a JSON string */
  recognize(image: RecognitionImage, ctx: ProviderContext): Promise<unknown>;
}

export type RecognitionErrorCode = "INPUT_INVALID" | "TIMEOUT" | "CANCELLED" | "PROVIDER_ERROR" | "SCHEMA_INVALID" | "EMPTY_RESULT" | "CONVERSION_FAILED";
export interface RecognitionError { code: RecognitionErrorCode; message: string; retryable: boolean; issues?: SchemaIssue[] }

export type Stage = "checking-image" | "waiting-for-provider" | "checking-result" | "building-circuit";

export interface Reading {
  id: string;
  confidence: number;
  readAs: string;
  flagged: boolean;
  reasons: string[];
  alternatives: Array<{ label: string; patch: Partial<Component>; confidence: number }>;
}

export interface RecognizedCandidate {
  circuit: Circuit;
  readings: Reading[];
  /** pairs of node names the provider marked as uncertain crossings */
  ambiguousJunctions: Array<[string, string]>;
  /** parts recognised but not simulatable by Spectral yet (excluded from `circuit`) */
  unsupported: Array<{ id: string; kind: string }>;
  /** non-fatal notes, e.g. ground guessed */
  notes: string[];
  /** V4: things the provider was unsure about that are not tied to one part (e.g. two reads disagreed on the wiring). Grading is withheld until the user acknowledges them. */
  doubts: string[];
  /** V4: photo quality warnings from preprocessing */
  qualityWarnings: string[];
  /** V4: where each part was seen, in the provider's image coordinates (for overlays) */
  image: { width: number; height: number };
  boxes: Record<string, [number, number, number, number]>;
}

export type RecognitionOutcome =
  | { ok: true; provider: string; durationMs: number; candidate: RecognizedCandidate }
  | { ok: false; provider: string; durationMs: number; error: RecognitionError };

export interface RecognizeOptions {
  timeoutMs?: number; // default 15 000
  signal?: AbortSignal; // user cancel
  maxBytes?: number; // default 12 MB
  allowedMime?: string[];
  confidenceThreshold?: number; // default 0.8 — flag readings below
  junctionThreshold?: number; // default 0.9 — crossings/junctions below are "ambiguous"
  onStage?: (s: Stage) => void;
  now?: () => number;
}

const DEFAULT_MIME = ["image/jpeg", "image/png", "image/webp", "image/heic"];

/** Strip control characters and cap length so provider text can be shown safely. */
export function sanitize(s: unknown, max = 300): string {
  const t = String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  return t.length > max ? t.slice(0, max) + "…" : t;
}

export async function recognizeCircuit(provider: RecognitionProvider, image: RecognitionImage, opts: RecognizeOptions = {}): Promise<RecognitionOutcome> {
  const now = opts.now ?? (() => Date.now());
  const t0 = now();
  const done = (o: { ok: true; candidate: RecognizedCandidate } | { ok: false; error: RecognitionError }): RecognitionOutcome =>
    ({ ...o, provider: provider.id, durationMs: now() - t0 }) as RecognitionOutcome;
  const fail = (code: RecognitionErrorCode, message: string, retryable: boolean, issues?: SchemaIssue[]) => done({ ok: false, error: { code, message, retryable, ...(issues ? { issues } : {}) } });

  // 1. input
  opts.onStage?.("checking-image");
  const maxBytes = opts.maxBytes ?? 12 * 1024 * 1024;
  if (!image || !(image.bytes instanceof Uint8Array) || image.bytes.length === 0) return fail("INPUT_INVALID", "The image is empty.", false);
  if (image.bytes.length > maxBytes) return fail("INPUT_INVALID", `The image is ${(image.bytes.length / 1048576).toFixed(1)} MB; the limit is ${(maxBytes / 1048576).toFixed(0)} MB.`, false);
  if (!(opts.allowedMime ?? DEFAULT_MIME).includes(image.mime)) return fail("INPUT_INVALID", `Unsupported image type ${sanitize(image.mime, 40)}. Use JPEG, PNG, WebP or HEIC.`, false);
  if (opts.signal?.aborted) return fail("CANCELLED", "Cancelled.", true);

  // 2. provider, with timeout and cancellation. A provider that ignores the signal is abandoned.
  opts.onStage?.("waiting-for-provider");
  const ctl = new AbortController();
  const timeoutMs = opts.timeoutMs ?? 15_000;
  let raw: unknown;
  try {
    raw = await new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => { ctl.abort(); reject(Object.assign(new Error("timeout"), { _kind: "TIMEOUT" })); }, timeoutMs);
      const onCancel = () => { clearTimeout(timer); ctl.abort(); reject(Object.assign(new Error("cancelled"), { _kind: "CANCELLED" })); };
      opts.signal?.addEventListener("abort", onCancel, { once: true });
      Promise.resolve()
        .then(() => provider.recognize(image, { signal: ctl.signal }))
        .then((v) => { clearTimeout(timer); opts.signal?.removeEventListener("abort", onCancel); resolve(v); },
              (e) => { clearTimeout(timer); opts.signal?.removeEventListener("abort", onCancel); reject(e); });
    });
  } catch (e) {
    const kind = (e as { _kind?: string })?._kind;
    if (kind === "TIMEOUT") return fail("TIMEOUT", `Recognition took longer than ${Math.round(timeoutMs / 1000)} s. Try again, or enter the circuit by hand.`, true);
    if (kind === "CANCELLED") return fail("CANCELLED", "Cancelled.", true);
    return fail("PROVIDER_ERROR", `The recognition service failed: ${sanitize((e as Error)?.message ?? e)}`, true);
  }

  // 3. schema
  opts.onStage?.("checking-result");
  if (typeof raw === "string") {
    try { raw = JSON.parse(raw); } catch { return fail("SCHEMA_INVALID", "The recognition service returned text that isn't JSON.", false, [{ path: "$", code: "TYPE", message: "not JSON" }]); }
  }
  const v = validateRecognition(raw);
  if (!v.ok) return fail("SCHEMA_INVALID", `The recognition result is malformed (${v.issues.length} problem${v.issues.length > 1 ? "s" : ""}).`, false, v.issues);
  if (v.value.parts.length === 0) return fail("EMPTY_RESULT", "No circuit parts were found. Retake the photo (dark pen, plain paper, fill the frame) or enter the circuit by hand.", true);

  // 4. conversion
  opts.onStage?.("building-circuit");
  try {
    return done({ ok: true, candidate: toCandidate(v.value, opts) });
  } catch (e) {
    return fail("CONVERSION_FAILED", sanitize((e as Error).message), false);
  }
}

const SAFE = /[^A-Za-z0-9_]/g;

/** Convert a validated provider result into Spectral's circuit model plus doubt lists. */
export function toCandidate(r: RecognitionResult, opts: Pick<RecognizeOptions, "confidenceThreshold" | "junctionThreshold"> = {}): RecognizedCandidate {
  const thr = opts.confidenceThreshold ?? 0.8, jthr = opts.junctionThreshold ?? 0.9;
  const notes: string[] = [];
  // net -> node name (sanitised, unique, ground "0")
  const nodeOfNet = new Map<string, string>();
  const usedNames = new Set<string>(["0"]);
  for (const n of r.nets) {
    if (r.ground && n.id === r.ground.net) { nodeOfNet.set(n.id, "0"); continue; }
    let name = n.id.replace(SAFE, "_") || "n";
    if (name === "0" || /^0+$/.test(name)) name = `n${name}`;
    let k = name, i = 2;
    while (usedNames.has(k)) k = `${name}_${i++}`;
    usedNames.add(k); nodeOfNet.set(n.id, k);
  }
  if (!r.ground) notes.push("No ground was recognised; mark one node as ground.");
  else if (r.ground.confidence < thr) notes.push(`Ground placement is uncertain (${Math.round(r.ground.confidence * 100)}%).`);
  const netOfTerm = new Map<string, string>();
  for (const n of r.nets) for (const t of n.terminals) netOfTerm.set(t, n.id);

  const components: Component[] = [], readings: Reading[] = [], unsupported: Array<{ id: string; kind: string }> = [];
  const usedIds = new Set<string>();
  const boxes: Record<string, [number, number, number, number]> = {};
  let floating = 0;
  for (const p of r.parts) {
    let id = p.id.replace(SAFE, "_") || "X";
    let k = id, i = 2;
    while (usedIds.has(k)) k = `${id}_${i++}`;
    id = k; usedIds.add(id);
    boxes[id] = p.bbox;
    if (!(SUPPORTED_KINDS as readonly string[]).includes(p.kind)) { unsupported.push({ id, kind: p.kind }); continue; }
    const nodes = p.terminals.map((t) => {
      const net = netOfTerm.get(t);
      if (net) return nodeOfNet.get(net)!;
      floating++;
      return `open_${id}_${floating}`; // unconnected terminal: the validator will report it
    }) as [string, string];
    const reasons: string[] = [];
    if (p.confidence < thr) reasons.push(`part ${Math.round(p.confidence * 100)}% sure`);
    const comp: Component = { id, kind: p.kind as Component["kind"], nodes };
    let readAs = p.kind as string;
    if (p.kind === "V" || p.kind === "I") {
      if (p.source) { comp.wave = p.source as Waveform; readAs = `${p.kind} ${p.source.type}`; }
      else if (p.value) {
        const pv = parseValueDetailed(p.value.text);
        if (pv) comp.wave = { type: "dc", value: pv.value }; else reasons.push("source value unreadable");
        readAs = p.value.text;
      } else reasons.push("no source value");
    } else if (p.value) {
      readAs = p.value.text;
      const pv = parseValueDetailed(p.value.text.replace(/(Ω|ohms?|F|H)$/i, ""));
      if (!pv || pv.value <= 0) reasons.push("value unreadable");
      else { comp.value = pv.value; if (pv.ambiguousMega) reasons.push("“M” means milli in SPICE"); }
      if ((p.value.confidence ?? 1) < thr) reasons.push(`value ${Math.round((p.value.confidence ?? 0) * 100)}% sure`);
    } else reasons.push("no value");
    components.push(comp);
    const alternatives: Reading["alternatives"] = (p.alternatives ?? []).flatMap((a) => {
      const patch: Partial<Component> = {};
      const kind = (a.kind ?? p.kind) as PartKind;
      if (!(SUPPORTED_KINDS as readonly string[]).includes(kind)) return [];
      if (a.kind) patch.kind = kind as Component["kind"];
      if (a.valueText) {
        const pv = parseValueDetailed(a.valueText.replace(/(Ω|ohms?|F|H)$/i, ""));
        if (!pv || pv.value <= 0) return [];
        if (kind === "V" || kind === "I") patch.wave = { type: "dc", value: pv.value }; else patch.value = pv.value;
      }
      return [{ label: [a.kind && a.kind !== p.kind ? kindName(kind) : "", a.valueText ?? ""].filter(Boolean).join(" "), patch, confidence: a.confidence }];
    });
    if ((p.kind === "V" || p.kind === "I") && p.polarityConfidence !== undefined && p.polarityConfidence < thr) {
      reasons.push(`polarity ${Math.round(p.polarityConfidence * 100)}% sure`);
      alternatives.push({ label: "Reverse polarity", patch: { nodes: [nodes[1], nodes[0]] }, confidence: 1 - p.polarityConfidence });
    }
    readings.push({ id, confidence: Math.min(p.confidence, p.value?.confidence ?? 1, p.polarityConfidence ?? 1), readAs, flagged: reasons.length > 0, reasons, alternatives });
  }

  const ambiguousJunctions: Array<[string, string]> = [];
  for (const j of r.junctions ?? []) {
    const [a, b] = j.nets.map((n) => nodeOfNet.get(n)!);
    if (j.confidence < jthr) ambiguousJunctions.push([a, b]);
    else if (j.kind === "junction") notes.push(`Nets ${a} and ${b} reported as a confident junction but given separately; joined.`);
  }
  // confident junctions mean the nets are one node
  const confidentJoins = (r.junctions ?? []).filter((j) => j.kind === "junction" && j.confidence >= jthr).map((j) => j.nets.map((n) => nodeOfNet.get(n)!) as [string, string]);
  const circuit = joinAll({ title: "Recognised circuit", components }, confidentJoins);
  for (const n of r.meta?.notes ?? []) notes.push(sanitize(n, 200));
  const doubts = (r.meta?.doubts ?? []).map((d) => sanitize(d, 200));
  const qualityWarnings = (r.meta?.quality?.warnings ?? []).map((w) => sanitize(w, 200));
  return { circuit, readings, ambiguousJunctions, unsupported, notes, doubts, qualityWarnings, image: r.image, boxes };
}

function joinAll(c: Circuit, pairs: Array<[string, string]>): Circuit {
  const parent = new Map<string, string>();
  const find = (x: string): string => { while (parent.has(x)) x = parent.get(x)!; return x; };
  for (const [a, b] of pairs) { const ra = find(a), rb = find(b); if (ra !== rb) { if (rb === "0") parent.set(ra, rb); else parent.set(rb, ra); } }
  return { ...c, components: c.components.map((k) => ({ ...k, nodes: [find(k.nodes[0]), find(k.nodes[1])] as [string, string] })) };
}

function kindName(k: PartKind): string {
  return ({ R: "Resistor", C: "Capacitor", L: "Inductor", V: "Voltage source", I: "Current source" } as Record<string, string>)[k] ?? k;
}
