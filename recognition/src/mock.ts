// Spectral recognition adapter — MOCK providers, authored by Claude.
// These return fixed, hand-written data. They are NOT recognition and must always be
// labelled as mocks wherever they are shown.

import type { RecognitionProvider } from "./adapter.ts";
import { SCHEMA_ID, type RecognitionResult } from "./schema.ts";

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((res, rej) => {
    const t = setTimeout(res, ms);
    signal.addEventListener("abort", () => { clearTimeout(t); rej(new Error("aborted")); }, { once: true });
  });

/** Returns `result` after `delayMs`, honouring cancellation. */
export function fixtureProvider(result: unknown, delayMs = 0, id = "mock-fixture"): RecognitionProvider {
  return { id, async recognize(_img, { signal }) { if (delayMs) await sleep(delayMs, signal); return structuredClone(result); } };
}
/** Never answers. `respectAbort=false` simulates a badly behaved provider that ignores the signal. */
export function hangingProvider(respectAbort = true): RecognitionProvider {
  return { id: "mock-hang", recognize: (_i, { signal }) => new Promise((_r, rej) => { if (respectAbort) signal.addEventListener("abort", () => rej(new Error("aborted"))); }) };
}
export function failingProvider(message: string, delayMs = 0): RecognitionProvider {
  return { id: "mock-fail", async recognize(_i, { signal }) { if (delayMs) await sleep(delayMs, signal); throw new Error(message); } };
}
export function rawProvider(raw: unknown, delayMs = 0): RecognitionProvider {
  return { id: "mock-raw", async recognize(_i, { signal }) { if (delayMs) await sleep(delayMs, signal); return raw; } };
}

/** Hand-written fixture for the prototype's "RC low-pass with load" sample sketch. */
export const RC_FIXTURE: RecognitionResult = {
  schema: SCHEMA_ID,
  image: { width: 1600, height: 900 },
  parts: [
    { id: "V1", kind: "V", terminals: ["V1.p", "V1.n"], bbox: [140, 300, 120, 240], confidence: 0.97,
      source: { type: "pulse", v1: 0, v2: 5, td: 0.5e-3, tr: 1e-6, tf: 1e-6, pw: 3e-3, per: 0 } },
    { id: "R1", kind: "R", terminals: ["R1.1", "R1.2"], bbox: [420, 150, 260, 90], confidence: 0.95, value: { text: "1k", confidence: 0.95 } },
    { id: "C1", kind: "C", terminals: ["C1.1", "C1.2"], bbox: [940, 300, 120, 240], confidence: 0.61, value: { text: "1u", confidence: 0.9 },
      alternatives: [{ kind: "C", valueText: "1u", confidence: 0.61 }, { kind: "R", valueText: "1k", confidence: 0.3 }] },
    { id: "R2", kind: "R", terminals: ["R2.1", "R2.2"], bbox: [1340, 300, 120, 240], confidence: 0.9, value: { text: "4.7", confidence: 0.52 },
      alternatives: [{ valueText: "4.7k", confidence: 0.52 }, { valueText: "47k", confidence: 0.25 }, { valueText: "4.7", confidence: 0.2 }] },
  ],
  nets: [
    { id: "in", terminals: ["V1.p", "R1.1"], confidence: 0.98 },
    { id: "out", terminals: ["R1.2", "C1.1", "R2.1"], confidence: 0.93 },
    { id: "gnd", terminals: ["V1.n", "C1.2", "R2.2"], confidence: 0.96 },
  ],
  ground: { net: "gnd", confidence: 0.97 },
};
