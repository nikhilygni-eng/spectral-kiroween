// Spectral recognition adapter — authored by Claude (Anthropic), not by Kiro.
//
// PROPOSED provider output schema "spectral.recognition/0.1". This is NOT the Task 3
// recognition schema (which Claude has not seen). Map Task 3 output onto this shape in a
// thin translator, or replace this file once Task 3's schema is known.

export const SCHEMA_ID = "spectral.recognition/0.1";

export const SUPPORTED_KINDS = ["R", "C", "L", "V", "I"] as const;
export const KNOWN_KINDS = [...SUPPORTED_KINDS, "diode", "led", "bjt", "mosfet", "opamp", "switch", "unknown"] as const;
export type PartKind = (typeof KNOWN_KINDS)[number];

export interface RecPart {
  id: string;
  kind: PartKind;
  /** exactly two terminal ids for the supported two-terminal kinds; more allowed for unsupported kinds */
  terminals: string[];
  bbox: [number, number, number, number]; // x, y, w, h in image pixels
  confidence: number; // 0..1
  value?: { text: string; confidence?: number };
  source?: { type: "dc"; value: number } | { type: "pulse"; v1: number; v2: number; td: number; tr: number; tf: number; pw: number; per: number } | { type: "sin"; vo: number; va: number; freq: number; td: number };
  alternatives?: Array<{ kind?: PartKind; valueText?: string; confidence: number }>;
  /** V and I only: how sure the provider is that terminals[0] is the + terminal (V) / arrow tail (I). Added in V4. */
  polarityConfidence?: number;
}
export interface RecNet { id: string; terminals: string[]; confidence: number }
export interface RecJunction { nets: [string, string]; kind: "junction" | "crossing"; confidence: number }
export interface RecognitionResult {
  schema: typeof SCHEMA_ID;
  image: { width: number; height: number };
  parts: RecPart[];
  nets: RecNet[];
  junctions?: RecJunction[];
  ground?: { net: string; confidence: number };
  /** V4: server-added context. Never contains circuit data the parts/nets don't. */
  meta?: { provider?: string; model?: string; reads?: number; notes?: string[]; doubts?: string[]; quality?: { warnings: string[]; enhanced: boolean; blurScore?: number } };
}

export interface SchemaIssue { path: string; code: "TYPE" | "REQUIRED" | "RANGE" | "ENUM" | "SCHEMA_VERSION" | "DUPLICATE_ID" | "UNKNOWN_REF" | "CONFLICT" | "LIMIT"; message: string }

export const LIMITS = { parts: 300, nets: 600, terminalsPerNet: 200, alternatives: 6, textLength: 64 };

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isStr = (x: unknown): x is string => typeof x === "string";

/** Hand-written validator (no dependencies). Collects every issue with a JSON path. */
export function validateRecognition(x: unknown): { ok: true; value: RecognitionResult } | { ok: false; issues: SchemaIssue[] } {
  const issues: SchemaIssue[] = [];
  const bad = (path: string, code: SchemaIssue["code"], message: string) => issues.push({ path, code, message });
  const conf = (v: unknown, path: string) => { if (!isNum(v) || v < 0 || v > 1) bad(path, "RANGE", "confidence must be a number in [0, 1]"); };
  const text = (v: unknown, path: string) => { if (!isStr(v)) bad(path, "TYPE", "must be a string"); else if (v.length > LIMITS.textLength) bad(path, "LIMIT", `longer than ${LIMITS.textLength} characters`); };

  if (!isObj(x)) return { ok: false, issues: [{ path: "$", code: "TYPE", message: "result must be a JSON object" }] };
  if (x.schema !== SCHEMA_ID) bad("$.schema", "SCHEMA_VERSION", `expected "${SCHEMA_ID}", got ${JSON.stringify(x.schema)}`);
  const img = x.image;
  let W = Infinity, H = Infinity;
  if (!isObj(img)) bad("$.image", "REQUIRED", "image {width, height} is required");
  else {
    if (!isNum(img.width) || img.width <= 0) bad("$.image.width", "RANGE", "must be > 0"); else W = img.width;
    if (!isNum(img.height) || img.height <= 0) bad("$.image.height", "RANGE", "must be > 0"); else H = img.height;
  }
  if (!Array.isArray(x.parts)) { bad("$.parts", "REQUIRED", "parts[] is required"); return { ok: false, issues }; }
  if (!Array.isArray(x.nets)) { bad("$.nets", "REQUIRED", "nets[] is required"); return { ok: false, issues }; }
  if (x.parts.length > LIMITS.parts) bad("$.parts", "LIMIT", `more than ${LIMITS.parts} parts`);
  if (x.nets.length > LIMITS.nets) bad("$.nets", "LIMIT", `more than ${LIMITS.nets} nets`);
  if (issues.some((i) => i.code === "LIMIT" && (i.path === "$.parts" || i.path === "$.nets"))) return { ok: false, issues };

  const partIds = new Set<string>(), termOwner = new Map<string, string>();
  x.parts.forEach((p, i) => {
    const P = `$.parts[${i}]`;
    if (!isObj(p)) return bad(P, "TYPE", "must be an object");
    if (!isStr(p.id) || !p.id) bad(`${P}.id`, "REQUIRED", "non-empty string id required");
    else if (partIds.has(p.id)) bad(`${P}.id`, "DUPLICATE_ID", `duplicate part id ${p.id}`);
    else partIds.add(p.id);
    if (!(KNOWN_KINDS as readonly string[]).includes(p.kind as string)) bad(`${P}.kind`, "ENUM", `unknown kind ${JSON.stringify(p.kind)}`);
    if (!Array.isArray(p.terminals) || p.terminals.length < 2 || !p.terminals.every(isStr)) bad(`${P}.terminals`, "TYPE", "at least two terminal id strings required");
    else {
      if ((SUPPORTED_KINDS as readonly string[]).includes(p.kind as string) && p.terminals.length !== 2) bad(`${P}.terminals`, "RANGE", `${p.kind} must have exactly 2 terminals`);
      for (const t of p.terminals) {
        if (termOwner.has(t)) bad(`${P}.terminals`, "DUPLICATE_ID", `terminal ${t} also belongs to ${termOwner.get(t)}`);
        else termOwner.set(t, String(p.id));
      }
    }
    const b = p.bbox;
    if (!Array.isArray(b) || b.length !== 4 || !b.every(isNum)) bad(`${P}.bbox`, "TYPE", "bbox must be [x, y, w, h] numbers");
    else if (b[2] <= 0 || b[3] <= 0 || b[0] < 0 || b[1] < 0 || b[0] + b[2] > W + 1 || b[1] + b[3] > H + 1) bad(`${P}.bbox`, "RANGE", "bbox must have positive size and lie inside the image");
    conf(p.confidence, `${P}.confidence`);
    if (p.value !== undefined) {
      if (!isObj(p.value)) bad(`${P}.value`, "TYPE", "must be {text, confidence?}");
      else { text(p.value.text, `${P}.value.text`); if (p.value.confidence !== undefined) conf(p.value.confidence, `${P}.value.confidence`); }
    }
    if (p.source !== undefined) {
      const s = p.source;
      const need: Record<string, string[]> = { dc: ["value"], pulse: ["v1", "v2", "td", "tr", "tf", "pw", "per"], sin: ["vo", "va", "freq", "td"] };
      if (!isObj(s) || !isStr(s.type) || !need[s.type]) bad(`${P}.source`, "ENUM", "source.type must be dc, pulse or sin");
      else for (const k of need[s.type]) if (!isNum(s[k])) bad(`${P}.source.${k}`, "REQUIRED", "finite number required");
      if (p.kind !== "V" && p.kind !== "I") bad(`${P}.source`, "CONFLICT", "only V and I parts may have a source");
    }
    if (p.polarityConfidence !== undefined) {
      conf(p.polarityConfidence, `${P}.polarityConfidence`);
      if (p.kind !== "V" && p.kind !== "I") bad(`${P}.polarityConfidence`, "CONFLICT", "only V and I parts have polarity");
    }
    if (p.alternatives !== undefined) {
      if (!Array.isArray(p.alternatives)) bad(`${P}.alternatives`, "TYPE", "must be an array");
      else {
        if (p.alternatives.length > LIMITS.alternatives) bad(`${P}.alternatives`, "LIMIT", `more than ${LIMITS.alternatives} alternatives`);
        p.alternatives.forEach((a, j) => {
          const A = `${P}.alternatives[${j}]`;
          if (!isObj(a)) return bad(A, "TYPE", "must be an object");
          if (a.kind === undefined && a.valueText === undefined) bad(A, "REQUIRED", "an alternative needs kind and/or valueText");
          if (a.kind !== undefined && !(KNOWN_KINDS as readonly string[]).includes(a.kind as string)) bad(`${A}.kind`, "ENUM", "unknown kind");
          if (a.valueText !== undefined) text(a.valueText, `${A}.valueText`);
          conf(a.confidence, `${A}.confidence`);
        });
      }
    }
  });

  const netIds = new Set<string>(), termNet = new Map<string, string>();
  x.nets.forEach((n, i) => {
    const N = `$.nets[${i}]`;
    if (!isObj(n)) return bad(N, "TYPE", "must be an object");
    if (!isStr(n.id) || !n.id) bad(`${N}.id`, "REQUIRED", "non-empty string id required");
    else if (netIds.has(n.id)) bad(`${N}.id`, "DUPLICATE_ID", `duplicate net id ${n.id}`);
    else netIds.add(n.id);
    conf(n.confidence, `${N}.confidence`);
    if (!Array.isArray(n.terminals) || !n.terminals.every(isStr)) return bad(`${N}.terminals`, "TYPE", "terminal id strings required");
    if (n.terminals.length > LIMITS.terminalsPerNet) bad(`${N}.terminals`, "LIMIT", "too many terminals");
    for (const t of n.terminals) {
      if (!termOwner.has(t)) bad(`${N}.terminals`, "UNKNOWN_REF", `terminal ${t} is not on any part`);
      else if (termNet.has(t) && termNet.get(t) !== n.id) bad(`${N}.terminals`, "CONFLICT", `terminal ${t} is in nets ${termNet.get(t)} and ${n.id}`);
      else termNet.set(t, String(n.id));
    }
  });
  if (x.junctions !== undefined) {
    if (!Array.isArray(x.junctions)) bad("$.junctions", "TYPE", "must be an array");
    else x.junctions.forEach((j, i) => {
      const J = `$.junctions[${i}]`;
      if (!isObj(j) || !Array.isArray(j.nets) || j.nets.length !== 2) return bad(J, "TYPE", "must be {nets:[a,b], kind, confidence}");
      for (const id of j.nets) if (!netIds.has(id as string)) bad(`${J}.nets`, "UNKNOWN_REF", `unknown net ${JSON.stringify(id)}`);
      if (j.kind !== "junction" && j.kind !== "crossing") bad(`${J}.kind`, "ENUM", "junction or crossing");
      conf(j.confidence, `${J}.confidence`);
    });
  }
  if (x.ground !== undefined) {
    if (!isObj(x.ground) || !netIds.has(x.ground.net as string)) bad("$.ground.net", "UNKNOWN_REF", "ground must reference a net id");
    else conf(x.ground.confidence, "$.ground.confidence");
  }
  if (x.meta !== undefined) {
    const m = x.meta;
    if (!isObj(m)) bad("$.meta", "TYPE", "must be an object");
    else {
      for (const k of ["notes", "doubts"] as const) if (m[k] !== undefined && (!Array.isArray(m[k]) || !(m[k] as unknown[]).every(isStr) || (m[k] as unknown[]).length > 50)) bad(`$.meta.${k}`, "TYPE", "must be an array of at most 50 strings");
      if (m.quality !== undefined && (!isObj(m.quality) || !Array.isArray(m.quality.warnings))) bad("$.meta.quality", "TYPE", "must be {warnings: string[], enhanced: boolean}");
    }
  }
  return issues.length ? { ok: false, issues } : { ok: true, value: x as unknown as RecognitionResult };
}
