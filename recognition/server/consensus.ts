// Spectral recognition server — two-read consensus (anti-fabrication). Authored by Claude, not by Kiro.
//
// Vision models occasionally "see" a part or wire that isn't there, or miss one. Reading the
// photo twice independently and comparing is a cheap check: anything the two reads don't agree
// on is turned into an explicit doubt for the user. Nothing from read B is silently added to
// read A, and nothing is silently removed: disagreements only LOWER confidence and add doubts.

import type { RecognitionResult, RecPart } from "../src/schema.ts";
import { toCandidate } from "../src/adapter.ts";
import { matchCircuits } from "../../core/src/match.ts";
import { parseValueDetailed } from "../../core/src/units.ts";

const iou = (a: number[], b: number[]) => {
  const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]);
  const x2 = Math.min(a[0] + a[2], b[0] + b[2]), y2 = Math.min(a[1] + a[3], b[1] + b[3]);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const uni = a[2] * a[3] + b[2] * b[3] - inter;
  return uni > 0 ? inter / uni : 0;
};
const num = (t?: string) => (t ? parseValueDetailed(t.replace(/(Ω|ohms?|F|H|V|A)$/i, ""))?.value : undefined);

export interface ConsensusReport { matchedParts: number; onlyInA: string[]; onlyInB: string[]; valueDisagreements: string[]; kindDisagreements: string[]; topologyAgrees: boolean }

export function combineReads(a: RecognitionResult, b: RecognitionResult, opts: { iouMin?: number; lowConf?: number } = {}): { result: RecognitionResult; report: ConsensusReport } {
  const iouMin = opts.iouMin ?? 0.3, low = opts.lowConf ?? 0.45;
  const out: RecognitionResult = structuredClone(a);
  const doubts: string[] = [...(out.meta?.doubts ?? [])];
  // greedy pairing by IoU (ties broken by kind agreement)
  const pairs: Array<[number, number, number]> = [];
  a.parts.forEach((pa, i) => b.parts.forEach((pb, j) => { const v = iou(pa.bbox, pb.bbox); if (v >= iouMin) pairs.push([i, j, v + (pa.kind === pb.kind ? 1 : 0)]); }));
  pairs.sort((x, y) => y[2] - x[2]);
  const usedA = new Set<number>(), usedB = new Set<number>(), pairOf = new Map<number, number>();
  for (const [i, j] of pairs) if (!usedA.has(i) && !usedB.has(j)) { usedA.add(i); usedB.add(j); pairOf.set(i, j); }

  const report: ConsensusReport = { matchedParts: pairOf.size, onlyInA: [], onlyInB: [], valueDisagreements: [], kindDisagreements: [], topologyAgrees: false };
  out.parts.forEach((p: RecPart, i) => {
    if (!pairOf.has(i)) {
      p.confidence = Math.min(p.confidence, low);
      report.onlyInA.push(p.id);
      doubts.push(`${p.id} was found in only one of two independent reads. Check it is really drawn.`);
      return;
    }
    const q = b.parts[pairOf.get(i)!];
    if (q.kind !== p.kind) {
      p.confidence = Math.min(p.confidence, low);
      p.alternatives = [...(p.alternatives ?? []), { kind: q.kind, confidence: q.confidence }].slice(0, 6);
      report.kindDisagreements.push(p.id);
    }
    const va = num(p.value?.text), vb = num(q.value?.text);
    const differ = (va === undefined) !== (vb === undefined) || (va !== undefined && vb !== undefined && Math.abs(va - vb) > 1e-9 * Math.max(Math.abs(va), Math.abs(vb)));
    if (differ) {
      if (p.value) p.value.confidence = Math.min(p.value.confidence ?? 1, low);
      p.confidence = Math.min(p.confidence, Math.max(low, p.confidence));
      if (q.value?.text) p.alternatives = [...(p.alternatives ?? []), { valueText: q.value.text, confidence: q.value.confidence ?? 0.5 }].slice(0, 6);
      report.valueDisagreements.push(p.id);
    }
  });
  b.parts.forEach((q, j) => { if (!usedB.has(j)) { report.onlyInB.push(q.id); doubts.push(`A second read saw a ${q.kind} (${q.id}${q.value?.text ? ` ${q.value.text}` : ""}) that isn't in this reading. Check the drawing and add it by hand if it's there.`); } });

  // wiring: compare structure (values ignored) of the two converted circuits
  const ca = toCandidate(a).circuit, cb = toCandidate(b).circuit;
  const m = matchCircuits(ca, cb, { relTol: 1e9, timeLimitMs: 300 });
  report.topologyAgrees = m.status === "match";
  if (!report.topologyAgrees) doubts.push(`The two independent reads disagree about how the wires connect (${m.status}). Check every connection before trusting a result.`);

  out.meta = { ...(out.meta ?? {}), reads: 2, doubts: doubts.slice(0, 50), notes: [...(out.meta?.notes ?? []), `consensus: ${report.matchedParts} parts matched, ${report.onlyInA.length + report.onlyInB.length} unmatched, wiring ${report.topologyAgrees ? "agrees" : "differs"}`].slice(0, 50) };
  return { result: out, report };
}
