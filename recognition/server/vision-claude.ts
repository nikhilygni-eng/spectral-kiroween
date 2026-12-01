// Spectral recognition server — Claude vision provider. Authored by Claude (Anthropic), not by Kiro.
//
// SERVER-SIDE ONLY. Holds the API key; never import this file into browser code.
// Status: implemented and tested against a local fake of the Messages API. NOT tested
// against the live API (no credentials were available in the build environment).
//
// API facts used (docs checked 2026-11-25, platform.claude.com):
//  - image block: {type:"image", source:{type:"base64", media_type, data}}, images before text
//  - formats: jpeg, png, gif, webp; 10 MB per image (base64); standard long edge 1568 px
//  - forced tool_choice returns 400 on Opus 5.5 / Sonnet 5.5 -> use tool_choice "auto" + strict:true
//  - strict schemas: additionalProperties:false everywhere; no min/max; <= 24 optional params

import { SCHEMA_ID, type RecognitionResult, type RecPart, KNOWN_KINDS } from "../src/schema.ts";

export const TOOL_NAME = "report_circuit";

/** Flat, all-required wire schema for the model. Translated to spectral.recognition/0.1 below. */
export const WIRE_TOOL = {
  name: TOOL_NAME,
  description:
    "Report the electronic circuit drawn in the photo. Report ONLY components and wires that are visibly drawn. " +
    "Never add parts or connections to make the circuit 'work'. Give honest confidences; low confidence is useful, not a failure. " +
    "Copy value text exactly as written. Use empty strings for anything not present or unreadable.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["parts", "nets", "junctions", "ground_net", "ground_confidence", "image_quality_notes"],
    properties: {
      parts: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["id", "kind", "terminals", "bbox", "confidence", "value_text", "value_confidence", "polarity_confidence", "alternatives"],
          properties: {
            id: { type: "string", description: "Label written next to the part (e.g. R1). If none, invent a short unique id like R_a." },
            kind: { type: "string", enum: [...KNOWN_KINDS] },
            terminals: { type: "array", items: { type: "string" }, description: "Terminal ids '<id>.1', '<id>.2'. For V: '.1' is the + terminal. For I: '.1' is the arrow tail (current flows from .1 through the source to .2)." },
            bbox: { type: "array", items: { type: "number" }, description: "[x, y, width, height] in pixels of THIS image, origin top-left." },
            confidence: { type: "number", description: "0..1: that this is a real drawn part of this kind." },
            value_text: { type: "string", description: "Value exactly as handwritten (e.g. '4.7k', '10uF', '5V'), or '' if none/unreadable." },
            value_confidence: { type: "number", description: "0..1 for the value reading; 0 if value_text is ''." },
            polarity_confidence: { type: "number", description: "V and I only: 0..1 that terminals[0] is + (V) or the arrow tail (I). Use 1 for other kinds." },
            alternatives: {
              type: "array",
              description: "Other plausible readings of this SAME drawn part (e.g. 4.7 vs 4.7k, capacitor vs resistor). Max 3.",
              items: {
                type: "object", additionalProperties: false, required: ["kind", "value_text", "confidence"],
                properties: { kind: { type: "string", enum: [...KNOWN_KINDS] }, value_text: { type: "string" }, confidence: { type: "number" } },
              },
            },
          },
        },
      },
      nets: {
        type: "array",
        description: "Each net = set of terminals joined by drawn wires or junction dots. Every terminal of every part appears in at most one net.",
        items: {
          type: "object", additionalProperties: false, required: ["id", "terminals", "confidence"],
          properties: { id: { type: "string" }, terminals: { type: "array", items: { type: "string" } }, confidence: { type: "number" } },
        },
      },
      junctions: {
        type: "array",
        description: "Places where two wires meet or cross and you are not certain whether they are joined. Keep the two nets SEPARATE in 'nets' and report them here.",
        items: {
          type: "object", additionalProperties: false, required: ["net_a", "net_b", "kind", "confidence"],
          properties: { net_a: { type: "string" }, net_b: { type: "string" }, kind: { type: "string", enum: ["junction", "crossing"] }, confidence: { type: "number", description: "0..1 that 'kind' is right." } },
        },
      },
      ground_net: { type: "string", description: "Net id with a drawn ground symbol or a node labelled 0/GND. '' if no ground is drawn. Never guess." },
      ground_confidence: { type: "number" },
      image_quality_notes: { type: "string", description: "Short note on blur, glare, cut-off parts, or illegible areas. '' if fine." },
    },
  },
} as const;

export const SYSTEM_PROMPT = [
  "You read photographs of hand-drawn electronic circuit schematics for a student homework checker.",
  "Your output is checked by a SPICE simulator and shown to the student for confirmation, so honesty matters more than completeness.",
  "Rules:",
  "1. Report only what is drawn. Do not add, remove, or 'fix' components or wires to make the circuit sensible.",
  "2. Copy values exactly as written, including units and prefixes. Do not convert or normalise. If unreadable, use '' and give alternatives if you can.",
  "3. A junction dot means connected. Wires that cross with no dot are not connected. If you cannot tell, keep the nets separate and add a 'junctions' entry.",
  "4. Report ground only if a ground symbol or a 0/GND label is drawn.",
  "5. Confidence is the probability you are right. Use low values when the drawing is blurry, faint, or ambiguous.",
  "6. Supported kinds: R, C, L, V (independent voltage source), I (independent current source). Report anything else with its own kind (diode, led, bjt, mosfet, opamp, switch, unknown); do not relabel it as a supported kind.",
  "7. The photo may be rotated, shadowed, or on lined/grid paper. Ignore paper lines, text that is not part of the circuit, and the student's working.",
  `Call the ${TOOL_NAME} tool exactly once with your reading.`,
].join("\n");

export interface ClaudeConfig {
  apiKey: string;
  baseUrl?: string; // default https://api.anthropic.com
  model?: string; // default claude-opus-5-5 (configurable; Sonnet/Haiku are cheaper)
  maxTokens?: number;
  maxRetries?: number; // retries for 5xx/529/network only
  fetchImpl?: typeof fetch;
}

export function buildRequest(cfg: Pick<ClaudeConfig, "model" | "maxTokens">, img: { base64: string; mediaType: string; width: number; height: number }) {
  return {
    model: cfg.model ?? "claude-opus-5-5",
    max_tokens: cfg.maxTokens ?? 4096,
    system: SYSTEM_PROMPT,
    tools: [WIRE_TOOL],
    tool_choice: { type: "auto" },
    messages: [{
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: img.mediaType, data: img.base64 } },
        { type: "text", text: `This image is ${img.width}×${img.height} pixels. Give bbox values in these pixel coordinates. Read the circuit and call ${TOOL_NAME}.` },
      ],
    }],
  };
}

export type UpstreamErrorCode = "UPSTREAM_AUTH" | "UPSTREAM_RATE_LIMITED" | "UPSTREAM_UNAVAILABLE" | "UPSTREAM_BAD_REQUEST" | "UPSTREAM_NETWORK" | "NO_STRUCTURED_OUTPUT" | "TRUNCATED" | "REFUSED";
export class UpstreamError extends Error {
  constructor(public code: UpstreamErrorCode, message: string, public retryable: boolean, public retryAfterS?: number, public requestId?: string) { super(message); }
}

/** Extract the tool input from a Messages API response, or explain why there is none. */
export function parseResponse(resp: any): unknown {
  const stop = resp?.stop_reason;
  if (stop === "refusal") throw new UpstreamError("REFUSED", "The vision model declined to read this image.", false);
  const block = Array.isArray(resp?.content) ? resp.content.find((b: any) => b?.type === "tool_use" && b?.name === TOOL_NAME) : undefined;
  if (!block) {
    if (stop === "max_tokens") throw new UpstreamError("TRUNCATED", "The vision model ran out of output space before finishing.", true);
    throw new UpstreamError("NO_STRUCTURED_OUTPUT", "The vision model did not return a structured circuit reading.", true);
  }
  if (stop === "max_tokens") throw new UpstreamError("TRUNCATED", "The vision model's reading was cut off.", true);
  return block.input;
}

const lc = (s: unknown) => (typeof s === "string" ? s.trim() : s);

/**
 * Translate the wire format into spectral.recognition/0.1. Does NOT invent data:
 * empty strings become absent fields; unknown enum casing is normalised (structured outputs
 * don't guarantee enum capitalisation); bboxes that overshoot the image by < 3 % are clamped
 * with a note, larger overshoots are left for the schema validator to reject.
 */
export function wireToSchema(w: any, dims: { width: number; height: number }): { result: RecognitionResult; notes: string[] } {
  const notes: string[] = [];
  const kindOf = (k: unknown): any => {
    const s = String(lc(k) ?? "");
    const hit = KNOWN_KINDS.find((x) => x.toLowerCase() === s.toLowerCase());
    return hit ?? s;
  };
  const W = dims.width, H = dims.height;
  const clampBox = (b: unknown, id: string): [number, number, number, number] => {
    if (!Array.isArray(b) || b.length !== 4) return b as any;
    let [x, y, bw, bh] = b.map(Number);
    const over = Math.max(-x, -y, x + bw - W, y + bh - H);
    if (over > 0 && over <= 0.03 * Math.max(W, H)) {
      const x0 = Math.max(0, x), y0 = Math.max(0, y);
      bw = Math.min(W, x + bw) - x0; bh = Math.min(H, y + bh) - y0; x = x0; y = y0;
      notes.push(`bbox of ${id} slightly outside the image; clamped`);
    }
    return [x, y, bw, bh];
  };
  const parts: RecPart[] = (Array.isArray(w?.parts) ? w.parts : []).map((p: any) => {
    const kind = kindOf(p?.kind);
    const out: any = { id: String(p?.id ?? ""), kind, terminals: p?.terminals, bbox: clampBox(p?.bbox, String(p?.id)), confidence: p?.confidence };
    const vt = typeof p?.value_text === "string" ? p.value_text.trim() : "";
    if (vt) out.value = { text: vt, confidence: p?.value_confidence };
    if (kind === "V" || kind === "I") out.polarityConfidence = p?.polarity_confidence;
    const alts = (Array.isArray(p?.alternatives) ? p.alternatives : []).slice(0, 3).map((a: any) => {
      const o: any = { confidence: a?.confidence };
      const ak = kindOf(a?.kind);
      if (ak && ak !== kind) o.kind = ak;
      const av = typeof a?.value_text === "string" ? a.value_text.trim() : "";
      if (av) o.valueText = av;
      return o;
    }).filter((o: any) => o.kind !== undefined || o.valueText !== undefined);
    if (alts.length) out.alternatives = alts;
    return out;
  });
  const nets = (Array.isArray(w?.nets) ? w.nets : []).map((n: any) => ({ id: String(n?.id ?? ""), terminals: n?.terminals, confidence: n?.confidence }));
  const junctions = (Array.isArray(w?.junctions) ? w.junctions : []).map((j: any) => ({ nets: [String(j?.net_a), String(j?.net_b)], kind: String(lc(j?.kind) ?? "").toLowerCase(), confidence: j?.confidence }));
  const result: any = { schema: SCHEMA_ID, image: { width: W, height: H }, parts, nets };
  if (junctions.length) result.junctions = junctions;
  const g = typeof w?.ground_net === "string" ? w.ground_net.trim() : "";
  if (g) result.ground = { net: g, confidence: w?.ground_confidence };
  if (typeof w?.image_quality_notes === "string" && w.image_quality_notes.trim()) notes.push(`model: ${w.image_quality_notes.trim().slice(0, 200)}`);
  return { result, notes };
}

/** One call to the Messages API. Maps HTTP failures to UpstreamError; never includes the key in messages. */
export async function callClaude(cfg: ClaudeConfig, img: { base64: string; mediaType: string; width: number; height: number }, signal: AbortSignal): Promise<{ wire: unknown; requestId?: string; usage?: unknown }> {
  const f = cfg.fetchImpl ?? fetch;
  const url = `${(cfg.baseUrl ?? "https://api.anthropic.com").replace(/\/$/, "")}/v1/messages`;
  const body = JSON.stringify(buildRequest(cfg, img));
  const maxRetries = cfg.maxRetries ?? 1;
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await f(url, { method: "POST", signal, headers: { "content-type": "application/json", "x-api-key": cfg.apiKey, "anthropic-version": "2023-06-01" }, body });
    } catch (e) {
      if (signal.aborted) throw e;
      if (attempt < maxRetries) { await backoff(attempt, signal); continue; }
      throw new UpstreamError("UPSTREAM_NETWORK", "Could not reach the vision service.", true);
    }
    const requestId = res.headers.get("request-id") ?? undefined;
    if (res.ok) {
      const json = await res.json();
      return { wire: parseResponse(json), requestId, usage: json?.usage };
    }
    const retryAfter = Number(res.headers.get("retry-after")) || undefined;
    await res.text().catch(() => ""); // drain; upstream error bodies are not forwarded to clients
    if (res.status === 401 || res.status === 403) throw new UpstreamError("UPSTREAM_AUTH", "The recognition server is not configured correctly (vision credentials rejected).", false, undefined, requestId);
    if (res.status === 429) throw new UpstreamError("UPSTREAM_RATE_LIMITED", "The vision service is busy. Try again shortly.", true, retryAfter, requestId);
    if (res.status >= 500 || res.status === 529) {
      if (attempt < maxRetries) { await backoff(attempt, signal); continue; }
      throw new UpstreamError("UPSTREAM_UNAVAILABLE", "The vision service is temporarily unavailable.", true, retryAfter, requestId);
    }
    throw new UpstreamError("UPSTREAM_BAD_REQUEST", `The vision service rejected the request (HTTP ${res.status}).`, false, undefined, requestId);
  }
}

function backoff(attempt: number, signal: AbortSignal) {
  return new Promise<void>((res, rej) => {
    const t = setTimeout(res, 400 * 2 ** attempt + Math.random() * 200);
    signal.addEventListener("abort", () => { clearTimeout(t); rej(new Error("aborted")); }, { once: true });
  });
}
