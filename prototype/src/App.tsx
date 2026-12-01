// Spectral UI prototype — authored by Claude.
// V5: native ngspice cross-check (EngineCheck) and passcode unlock (Unlock) talk to the Spectral server.
// Real: validation, netlist generation, MNA simulation, answer comparison arithmetic.
// Mock: recognition output (samples.ts), recognizer confidences, explanation text is templated.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  formatSI, parseValueDetailed, solve, toNetlist, validate, hasErrors, NetlistError,
  type Circuit, type Component, type SolveResult,
} from "../../core/src/index.ts";
import { LOW_CONFIDENCE, SAMPLES, type PlacedComponent, type Sample } from "./samples.ts";
import { gradeAnswer, simulationKey, type EngineCheck as CoreEngineCheck, type Verdict, GROUND } from "../../core/src/index.ts";
import { recognizeCircuit, type RecognitionOutcome, type RecognitionProvider, type Stage } from "../../recognition/src/adapter.ts";
import { RC_FIXTURE, failingProvider, fixtureProvider, hangingProvider, rawProvider } from "../../recognition/src/mock.ts";
import { httpProvider } from "../../recognition/src/http-provider.ts";
import { PartsEditor } from "./PartsEditor.tsx";
import { Schematic, valueText, type Probe, type SchematicHandle } from "./Schematic.tsx";
import { WaveformPlot } from "./Waveform.tsx";
import { computeProgress } from "./progress.ts";

const PROBE_COLORS = ["#3EE6B4", "#9D8CFF", "#F2C14E", "#7CC4FF"]; // V7: mint, violet, amber, sky (coral stays reserved for doubt)
const KIND_NAME: Record<Component["kind"], string> = { R: "Resistor", C: "Capacitor", L: "Inductor", V: "Voltage source", I: "Current source" };
const DEFAULT_VALUE: Record<"R" | "C" | "L", number> = { R: 1e3, C: 1e-6, L: 1e-3 };
const DEFAULT_PROBES: Record<string, string[]> = { rc: ["in", "out"], bridge: ["a", "b"] };

type Tab = "wave" | "values" | "parts" | "netlist";
/** Build-time: where the standalone copy of this page lives (set in build.mjs); "" = none. */
declare const __STANDALONE_URL__: string;
const STANDALONE_URL = typeof __STANDALONE_URL__ === "string" ? __STANDALONE_URL__ : "";
/** claude.ai artifact links may reopen the same app or ask the viewer to sign in; a real deployment URL won't. */
const STANDALONE_NOTE = /^https:\/\/claude\.ai\//.test(STANDALONE_URL) ? " (you may need to sign in to Claude there)" : "";
const EMBEDDED = (() => { try { return window.self !== window.top; } catch { return true; } })();

/** Test providers. None of these is recognition: they return fixed data or fail on purpose. */
const PROVIDERS: Record<string, { label: string; make: () => RecognitionProvider; timeoutMs: number; live?: boolean }> = {
  live: { label: "Live: Spectral recognition server", make: () => httpProvider("/api/recognize", "spectral-server"), timeoutMs: 90000, live: true },
  fixture: { label: "Mock: fixed result for the RC sketch", make: () => fixtureProvider(RC_FIXTURE, 2200, "mock-fixture"), timeoutMs: 15000 },
  crossing: { label: "Mock: result with an uncertain wire crossing", make: () => fixtureProvider(crossingFixture(), 1800, "mock-crossing"), timeoutMs: 15000 },
  timeout: { label: "Mock: provider never answers (4 s limit)", make: () => hangingProvider(true), timeoutMs: 4000 },
  malformed: { label: "Mock: malformed output", make: () => rawProvider({ schema: "spectral.recognition/0.1", parts: [{ id: "R1" }] }, 900), timeoutMs: 15000 },
  error: { label: "Mock: service error", make: () => failingProvider("503 upstream unavailable", 1200), timeoutMs: 15000 },
  empty: { label: "Mock: no parts found", make: () => rawProvider({ schema: "spectral.recognition/0.1", image: { width: 10, height: 10 }, parts: [], nets: [] }, 900), timeoutMs: 15000 },
};
function crossingFixture() {
  const r = structuredClone(RC_FIXTURE);
  r.nets[1].terminals = r.nets[1].terminals.filter((t) => t !== "R2.1");
  r.nets.push({ id: "out2", terminals: ["R2.1"], confidence: 0.9 });
  r.junctions = [{ nets: ["out", "out2"], kind: "crossing", confidence: 0.55 }];
  return r;
}
const STAGES: Array<[Stage, string]> = [["checking-image", "Checking the image"], ["waiting-for-provider", "Waiting for the recognizer"], ["checking-result", "Checking the result"], ["building-circuit", "Building the circuit"]];
type RecRun = { phase: "idle" } | { phase: "running"; stage: Stage; started: number; provider: string } | { phase: "error"; outcome: Extract<RecognitionOutcome, { ok: false }> };

const clone = (s: Sample) => s.components.map((c) => ({ ...c, nodes: [...c.nodes] as [string, string] }));
const flaggedOf = (cs: PlacedComponent[]) => cs.filter((c) => !c.confirmed && c.recog.confidence < LOW_CONFIDENCE);

/** Simulate and read the value the question asks for (real solve; null if it fails). */
function answerOf(sample: Sample, comps: PlacedComponent[]): number | null {
  const r = solve({ title: sample.title, components: comps }, sample.analysis, { timeoutMs: 800 });
  if (!r.ok) return null;
  const m = sample.question.measure;
  if (r.type === "op") return m.kind === "op-voltage" ? r.voltages[m.node] ?? null : null;
  if (m.kind !== "tran-voltage-at") return null;
  const k = r.time.findIndex((t) => t >= m.t - 1e-12);
  return k < 0 ? null : r.voltages[m.node]?.[k] ?? null;
}

export interface Doubt { id: string; impact: number; alts: Array<{ label: string; answer: number | null }> }

/** For each flagged part: what the asked answer would be under each alternative reading. */
function doubtsOf(sample: Sample, comps: PlacedComponent[]): Doubt[] {
  return flaggedOf(comps).map((f) => {
    const alts = (f.recog.alternatives ?? []).map((a) => ({
      label: a.label,
      answer: answerOf(sample, comps.map((c) => (c.id === f.id ? { ...c, ...a.patch } : c))),
    }));
    const vals = alts.map((a) => a.answer).filter((v): v is number => v !== null);
    const hi = Math.max(...vals), lo = Math.min(...vals);
    const impact = vals.length > 1 ? (hi - lo) / Math.max(Math.abs(hi), Math.abs(lo), 1e-12) : 0;
    return { id: f.id, impact, alts };
  }).sort((a, b) => b.impact - a.impact);
}

export function App({ initialSample, sampleRequest = 0 }: { initialSample?: string; sampleRequest?: number } = {}) {
  const [sampleKey, setSampleKey] = useState(SAMPLES[0].key);
  const sample = SAMPLES.find((s) => s.key === sampleKey)!;
  const [comps, setComps] = useState<PlacedComponent[]>(() => clone(SAMPLES[0]));
  const [history, setHistory] = useState<PlacedComponent[][]>([]);
  const [selected, setSelected] = useState<string | null>("R2");
  // Keyboard users: when the inspector swaps its content (a reading is resolved, the queue moves on,
  // or it closes), the button they pressed disappears and focus would fall to <body>. Keep them here.
  const inspectorRef = useRef<HTMLElement>(null);
  const firstSelect = useRef(true);
  useEffect(() => {
    if (firstSelect.current) { firstSelect.current = false; return; }
    const a = document.activeElement;
    if (a && a !== document.body && a.isConnected) return;
    inspectorRef.current?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
  }, [selected]);
  const [probes, setProbes] = useState<Probe[]>(DEFAULT_PROBES.rc.map((n, i) => ({ node: n, color: PROBE_COLORS[i] })));
  const [layer, setLayer] = useState<"sketch" | "schematic" | "both">("both");
  const [taps, setTaps] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [tab, setTab] = useState<Tab>("wave");
  const [photo, setPhoto] = useState<string | null>(null);
  const [bornKey, setBornKey] = useState(0);
  const [answer, setAnswer] = useState("4.1");
  // V6: a verdict is bound to the exact inputs it was computed for; any other inputs hide it
  const [graded, setGraded] = useState<{ v: Verdict; key: string } | null>(null);
  const setVerdict = (v: null) => { if (v === null) setGraded(null); };
  const [grading, setGrading] = useState(false);
  const [providerKey, setProviderKey] = useState("fixture");
  const userChoseProvider = useRef(false);
  // Upload: one hidden input, opened by an explicit button inside the user's tap
  const fileRef = useRef<HTMLInputElement>(null);
  const [pickerIssue, setPickerIssue] = useState(false);
  const pickerWatch = useRef<() => void>(() => {});
  const openPicker = () => {
    const input = fileRef.current;
    if (!input || rec.phase === "running") return;
    pickerWatch.current();
    setPickerIssue(false);
    // Some in-app browsers (notably Android WebViews whose host app doesn't support file choosers)
    // silently ignore file inputs. A real picker makes the page lose focus or visibility, or ends
    // in change/cancel; if none of that happens in 2 s, say so and offer a way out.
    let reacted = false;
    const react = () => { reacted = true; cleanup(); };
    const onVis = () => { if (document.visibilityState === "hidden") react(); };
    const timer = window.setTimeout(() => { if (!reacted) setPickerIssue(true); cleanup(); }, 2000);
    const cleanup = () => { clearTimeout(timer); removeEventListener("blur", react); document.removeEventListener("visibilitychange", onVis); input.removeEventListener("cancel", react); input.removeEventListener("change", react); };
    pickerWatch.current = cleanup;
    addEventListener("blur", react); document.addEventListener("visibilitychange", onVis);
    input.addEventListener("cancel", react); input.addEventListener("change", react);
    try { input.value = ""; input.click(); } catch { cleanup(); setPickerIssue(true); }
  };
  const photoSeq = useRef(0);
  /** Remove the photo and invalidate any decode still in flight for it. */
  const clearPhoto = () => { photoSeq.current++; setPhoto(null); };
  const [rec, setRec] = useState<RecRun>({ phase: "idle" });
  const [elapsed, setElapsed] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const [ambiguous, setAmbiguous] = useState<Array<[string, string]>>([]);
  const [unsupported, setUnsupported] = useState<Array<{ id: string; kind: string }>>([]);
  const [ackKey, setAckKey] = useState("");
  const [source, setSource] = useState<"sample" | "mock" | "live">("sample");
  const [detections, setDetections] = useState<{ w: number; h: number; boxes: Record<string, [number, number, number, number]> } | null>(null);
  const [recDoubts, setRecDoubts] = useState<string[]>([]);
  const [qualityWarnings, setQualityWarnings] = useState<string[]>([]);
  const [doubtsAck, setDoubtsAck] = useState(false);
  const [liveNode, setLiveNode] = useState("");
  // Server capabilities (null = no Spectral server here, e.g. a file:// or static preview)
  const [health, setHealth] = useState<Health | "checking" | null>("checking");
  const [healthTick, setHealthTick] = useState(0);
  const refreshHealth = useCallback(() => setHealthTick((n) => n + 1), []);
  useEffect(() => {
    if (location.protocol === "file:") { setHealth(null); return; }
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 4000);
    fetch("/api/health", { signal: ac.signal, credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((h) => setHealth(h && h.ok ? h : null))
      .catch(() => setHealth(null))
      .finally(() => clearTimeout(t));
    return () => { clearTimeout(t); ac.abort(); };
  }, [healthTick]);
  const liveStatus: "checking" | "ready" | "locked" | "not-configured" | "no-server" =
    health === "checking" ? "checking" : !health ? "no-server" : !health.configured ? "not-configured" : health.authRequired && !health.authenticated ? "locked" : "ready";
  // Server mode: when a recognition server is configured here, use it (locked → its unlock form shows).
  // Never overrides a provider the user picked; a static preview keeps the labelled mock.
  useEffect(() => {
    if (!userChoseProvider.current && health && health !== "checking" && health.configured && providerKey !== "live") setProviderKey("live");
  }, [health]); // eslint-disable-line react-hooks/exhaustive-deps
  const ngspiceVersion = health && health !== "checking" ? health.ngspice ?? null : null;
  // V6: the passcode protects every server endpoint, whether or not a vision key is configured
  const serverLocked = !!health && health !== "checking" && !!health.authRequired && !health.authenticated;
  // the analysis + question in force: the sample's, or a DC node question for a live reading
  const task: Sample = useMemo(() => (source === "live"
    ? { ...sample, analysis: { type: "op" }, question: { prompt: `DC voltage at node ${liveNode || "?"}`, unit: "V", measure: { kind: "op-voltage", node: liveNode } } }
    : sample), [source, sample, liveNode]);
  const [copied, setCopied] = useState(false);
  const [verify, setVerify] = useState<VerifyState>({ state: "idle" });
  const schem = useRef<SchematicHandle>(null);
  const ansInput = useRef<HTMLInputElement>(null);

  const loadSample = (key: string) => {
    const s = SAMPLES.find((x) => x.key === key)!;
    setSampleKey(key); setComps(clone(s)); setHistory([]); setTaps(0); setVerdict(null); clearPhoto();
    setAmbiguous([]); setUnsupported([]); setAckKey(""); setSource("sample"); setRec({ phase: "idle" });
    setDetections(null); setRecDoubts([]); setQualityWarnings([]); setDoubtsAck(false); abortRef.current?.abort();
    setSelected(doubtsOf(s, clone(s))[0]?.id ?? null);
    setProbes(DEFAULT_PROBES[key].map((n, i) => ({ node: n, color: PROBE_COLORS[i] })));
    setAnswer(""); setBornKey((k) => k + 1); setCursor(0);
  };
  // V6 landing: #/workspace/sample/<key> opens that sample (RC is already the default)
  // A sample link opens that sample; asking for the sample already open keeps the user's edits.
  useEffect(() => { if (initialSample && initialSample !== sampleKey && SAMPLES.some((x) => x.key === initialSample)) loadSample(initialSample); }, [initialSample, sampleRequest]); // eslint-disable-line react-hooks/exhaustive-deps


  const edit = useCallback((id: string, patch: Partial<PlacedComponent>, countsAsTap = true) => {
    setHistory((h) => [...h.slice(-30), comps]);
    const next = comps.map((c) => (c.id === id ? { ...c, ...patch } : c));
    setComps(next);
    if (countsAsTap) setTaps((t) => t + 1);
    setVerdict(null);
    // resolving a flagged part jumps to the next one, so a full review is one tap per doubt
    const wasFlagged = flaggedOf(comps).some((c) => c.id === id);
    if (wasFlagged && patch.confirmed) setSelected(doubtsOf(task, next)[0]?.id ?? null);
  }, [comps, task]);

  const remove = (id: string) => {
    setHistory((h) => [...h.slice(-30), comps]);
    setComps((cs) => cs.filter((c) => c.id !== id));
    setSelected(null); setTaps((t) => t + 1); setVerdict(null);
  };

  const undo = useCallback(() => {
    setHistory((h) => {
      if (!h.length) return h;
      setComps(h[h.length - 1]);
      setTaps((t) => Math.max(0, t - 1));
      return h.slice(0, -1);
    });
  }, []);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "z") { e.preventDefault(); undo(); }
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [undo]);

  // ---- real computation ----
  const circuit: Circuit = useMemo(() => ({ title: sample.title, components: comps }), [comps, sample.title]);
  const issues = useMemo(() => validate(circuit), [circuit]);
  const { result, ms } = useMemo(() => {
    const t0 = performance.now();
    const r: SolveResult = solve(circuit, task.analysis, { timeoutMs: 1500 });
    return { result: r, ms: performance.now() - t0 };
  }, [circuit, task.analysis]);
  const netlist = useMemo(() => {
    try { return { ok: true as const, text: toNetlist(circuit, task.analysis) }; }
    catch (e) { return { ok: false as const, text: e instanceof NetlistError ? e.message : String(e) }; }
  }, [circuit, task.analysis]);

  // V6: every cross-check carries the simulationKey of the inputs it ran on. A result that
  // arrives after the circuit changed is dropped, and a stored one for other inputs reads as idle.
  const simKey = useMemo(() => simulationKey(circuit, task.analysis), [circuit, task.analysis]);
  const simKeyRef = useRef(simKey); simKeyRef.current = simKey;
  const verifyNow: VerifyState = "key" in verify && verify.key !== simKey ? { state: "idle" } : verify;
  const runVerify = async (): Promise<CoreEngineCheck | null> => {
    const key = simKey;
    const settle = (v: VerifyState) => { if (simKeyRef.current === key) setVerify(v); return simKeyRef.current === key; };
    setVerify({ state: "running", key });
    const body = { circuit: { title: circuit.title, components: circuit.components.map(({ id, kind, nodes, value, wave }) => ({ id, kind, nodes, value, wave })) }, analysis: task.analysis };
    try {
      const r = await fetch("/api/simulate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
      const j = await r.json().catch(() => null);
      if (r.status === 401) { refreshHealth(); settle({ state: "error", key, native: false, message: "The server needs the access passcode." }); return null; }
      if (!r.ok || !j) { settle({ state: "error", key, native: false, message: j?.error?.message ?? `HTTP ${r.status}` }); return null; }
      if (!j.native?.ok) {
        const detail = `${j.native?.error?.code ?? "FAILED"}: ${j.native?.error?.message ?? "failed"}`;
        if (!settle({ state: "error", key, native: true, message: `ngspice ${detail}` })) return null;
        return { key, status: "failed", engine: String(j.version), maxRelDiff: null, detail };
      }
      const done: VerifyState = { state: "done", key, agrees: !!j.agrees, version: String(j.version), maxRelDiff: j.maxRelDiff, ms: j.native.durationMs, note: j.note ?? "" };
      if (!settle(done)) return null; // circuit changed while ngspice ran: this result is for other inputs
      return { key, status: j.agrees ? "agree" : "disagree", engine: String(j.version), maxRelDiff: j.maxRelDiff, detail: j.note ?? "" };
    } catch { settle({ state: "error", key, native: false, message: "The Spectral server can't be reached." }); return null; }
  };
  const currentEngineCheck = (): CoreEngineCheck | undefined => {
    const v = verifyNow;
    if (v.state === "done") return { key: v.key, status: v.agrees ? "agree" : "disagree", engine: v.version, maxRelDiff: v.maxRelDiff, detail: v.note };
    if (v.state === "error" && v.native) return { key: v.key, status: "failed", engine: ngspiceVersion ?? "ngspice", maxRelDiff: null, detail: v.message };
    return undefined;
  };
  // grading requires engine agreement whenever native ngspice is reachable for this user
  const requireAgreement = !!ngspiceVersion && !serverLocked;

  useEffect(() => {
    if (result.ok && result.type === "tran") setCursor((c) => (c === 0 || c >= result.time.length ? Math.round(result.time.length * 0.5) : c));
  }, [result]);

  const tNow = result.ok && result.type === "tran" ? result.time[Math.min(cursor, result.time.length - 1)] : null;
  const vAt = (node: string): number | null => {
    if (!result.ok) return null;
    if (result.type === "op") return result.voltages[node] ?? null;
    return result.voltages[node]?.[Math.min(cursor, result.time.length - 1)] ?? null;
  };
  const iAt = (id: string): number | null => {
    if (!result.ok) return null;
    if (result.type === "op") return result.currents[id] ?? null;
    return result.currents[id]?.[Math.min(cursor, result.time.length - 1)] ?? null;
  };

  const flagged = flaggedOf(comps);
  const doubts = useMemo(() => doubtsOf(task, comps), [task, comps]);
  const problemIds = new Set(issues.filter((i) => i.severity === "error").flatMap((i) => i.componentIds));
  const problemNodes = new Set(issues.filter((i) => i.severity === "error").flatMap((i) => i.nodes));
  const sel = comps.find((c) => c.id === selected) ?? null;

  const toggleProbe = (node: string) => {
    setProbes((ps) => {
      if (ps.some((p) => p.node === node)) return ps.filter((p) => p.node !== node);
      const used = new Set(ps.map((p) => p.color));
      const color = PROBE_COLORS.find((c) => !used.has(c));
      if (!color) return [...ps.slice(1), { node, color: ps[0].color }];
      return [...ps, { node, color }];
    });
  };

  const warningKey = issues.filter((i) => i.severity === "warning").map((i) => i.message).join("|");
  const warningsAcknowledged = !!warningKey && ackKey === warningKey;
  const check = async () => {
    const m = task.question.measure;
    const key = simKey;
    let ec = currentEngineCheck();
    // with ngspice reachable, cross-check first (once per circuit), then grade on that result
    if (requireAgreement && !ec && answer.trim()) {
      setGrading(true);
      ec = (await runVerify()) ?? undefined;
      setGrading(false);
      if (simKeyRef.current !== key) return; // edited while waiting: never grade stale inputs
    }
    setGraded({ key, v: gradeAnswer({
      circuit, analysis: task.analysis, unit: task.question.unit as "V",
      recognitionDoubts: [...recDoubts], recognitionDoubtsAcknowledged: doubtsAck,
      measure: m.kind === "op-voltage" ? { kind: "op-voltage", node: m.node } : { kind: "tran-voltage-at", node: m.node, t: m.t },
      answer, engine: "preview", unconfirmed: flagged.map((f) => f.label), ambiguousJunctions: ambiguous, unsupported, warningsAcknowledged,
      engineCheck: ec, requireEngineAgreement: requireAgreement,
    }) });
  };
  const verdict: Verdict | null = graded && graded.key === simKey ? graded.v : null;
  const disputed = verifyNow.state === "done" ? !verifyNow.agrees : verifyNow.state === "error" && verifyNow.native;

  const resolveJunction = (pair: [string, string], connected: boolean) => {
    setHistory((h) => [...h.slice(-30), comps]);
    if (connected) {
      const [a, b] = pair[1] === GROUND ? [pair[1], pair[0]] : pair; // keep ground's name
      setComps((cs) => cs.map((c) => ({ ...c, nodes: c.nodes.map((n) => (n === b ? a : n)) as [string, string] })));
    }
    setAmbiguous((xs) => xs.filter((x) => x !== pair));
    setTaps((t) => t + 1); setVerdict(null);
  };

  const runRecognition = async (file: File) => {
    abortRef.current?.abort();
    const ctl = new AbortController(); abortRef.current = ctl;
    const prov = PROVIDERS[providerKey];
    const started = performance.now();
    setRec({ phase: "running", stage: "checking-image", started, provider: prov.label });
    try {
    let bytes: Uint8Array;
    try { bytes = new Uint8Array(await file.arrayBuffer()); }
    catch {
      if (abortRef.current !== ctl) return;
      setRec({ phase: "error", outcome: { ok: false, provider: prov.label, durationMs: performance.now() - started, error: { code: "INPUT_INVALID", message: "Couldn't read that file from your device. Try another photo, or save it to your gallery first.", retryable: true } } as unknown as Extract<RecognitionOutcome, { ok: false }> });
      return;
    }
    const out = await recognizeCircuit(prov.make(), { bytes, mime: file.type || "application/octet-stream" }, {
      timeoutMs: prov.timeoutMs, signal: ctl.signal,
      onStage: (stage) => setRec((r) => (r.phase === "running" ? { ...r, stage } : r)),
    });
    if (abortRef.current !== ctl) return; // superseded by a newer upload: never let a stale response overwrite it
    if (!out.ok) {
      if (/passcode/i.test(out.error.message)) refreshHealth(); // session expired or missing: show the unlock form
      setRec(out.error.code === "CANCELLED" ? { phase: "idle" } : { phase: "error", outcome: out }); return;
    }
    setRecDoubts(out.candidate.doubts); setQualityWarnings(out.candidate.qualityWarnings); setDoubtsAck(false);
    if (prov.live) {
      const placedLive: PlacedComponent[] = out.candidate.circuit.components.map((c) => {
        const rd = out.candidate.readings.find((r) => r.id === c.id)!;
        return { ...c, label: c.id, at: [[0, 0], [0, 0]], confirmed: !rd.flagged,
          recog: { confidence: rd.flagged ? Math.min(rd.confidence, LOW_CONFIDENCE - 0.01) : rd.confidence, readAs: rd.readAs, alternatives: rd.alternatives.map((a) => ({ label: a.label, patch: a.patch })) } };
      });
      setComps(placedLive); setHistory([]); setTaps(0); setVerdict(null);
      setAmbiguous(out.candidate.ambiguousJunctions); setUnsupported(out.candidate.unsupported); setAckKey("");
      setDetections({ w: out.candidate.image.width, h: out.candidate.image.height, boxes: out.candidate.boxes });
      const nodes = [...new Set(out.candidate.circuit.components.flatMap((c) => c.nodes))].filter((n) => n !== GROUND);
      // prefer a node that isn't pinned directly by a voltage source (those answers are trivial)
      const pinned = new Set(out.candidate.circuit.components.filter((c) => c.kind === "V").flatMap((c) => c.nodes));
      setLiveNode(nodes.find((n) => !pinned.has(n)) ?? nodes[0] ?? "");
      setSource("live"); setRec({ phase: "idle" }); setLayer("both"); setProbes([]);
      setSelected(out.candidate.readings.find((r) => r.flagged)?.id ?? null);
      return;
    }
    setDetections(null);
    // place the candidate onto the RC sample's drawing (the only layout this prototype has)
    const s = SAMPLES.find((x) => x.key === "rc")!;
    const placed: PlacedComponent[] = out.candidate.circuit.components.map((c) => {
      const layout = s.components.find((x) => x.id === c.id);
      const rd = out.candidate.readings.find((r) => r.id === c.id)!;
      return {
        ...c, label: c.id, at: layout?.at ?? [[0, 0], [0, 0]],
        recog: { confidence: rd.flagged ? Math.min(rd.confidence, LOW_CONFIDENCE - 0.01) : rd.confidence, readAs: rd.readAs, alternatives: rd.alternatives.map((a) => ({ label: a.label, patch: a.patch })) },
        confirmed: !rd.flagged,
      };
    });
    setSampleKey("rc"); setComps(placed); setHistory([]); setTaps(0); setVerdict(null);
    setAmbiguous(out.candidate.ambiguousJunctions); setUnsupported(out.candidate.unsupported); setAckKey("");
    setSource("mock"); setRec({ phase: "idle" }); setBornKey((k) => k + 1); setLayer("both");
    setSelected(doubtsOf(s, placed)[0]?.id ?? null);
    } catch {
      // unexpected failure: say so, but only if this is still the current request
      if (abortRef.current !== ctl) return;
      setRec({ phase: "error", outcome: { ok: false, provider: prov.label, durationMs: performance.now() - started, error: { code: "PROVIDER_ERROR", message: "Something went wrong while reading the photo. Nothing was changed; try again, use a sample, or enter parts by hand.", retryable: true } } as unknown as Extract<RecognitionOutcome, { ok: false }> });
    }
  };

  useEffect(() => {
    if (rec.phase !== "running") return;
    const id = setInterval(() => setElapsed(performance.now() - rec.started), 100);
    return () => clearInterval(id);
  }, [rec]);

  const onFile = (f: File | undefined) => {
    if (!f) return;
    setPickerIssue(false);
    const seq = ++photoSeq.current; // a slower decode of an older photo must never replace a newer one
    const show = (url: string | null) => { if (photoSeq.current === seq) setPhoto(url); };
    if (f.type.startsWith("image/") || !f.type) {
      const viaReader = () => { try { const r = new FileReader(); r.onload = () => show(String(r.result)); r.onerror = () => show(null); r.readAsDataURL(f); } catch { show(null); } };
      // decode with EXIF orientation applied (as the server does), so overlay boxes line up
      if (typeof createImageBitmap !== "function") viaReader();
      else {
        let p: Promise<ImageBitmap>;
        try { p = createImageBitmap(f, { imageOrientation: "from-image" }); } catch { p = Promise.reject(new Error("createImageBitmap threw")); }
        p.then((bmp) => {
          const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
          const cv = document.createElement("canvas");
          cv.width = Math.round(bmp.width * scale); cv.height = Math.round(bmp.height * scale);
          const ctx = cv.getContext("2d");
          if (!ctx) throw new Error("no 2d context");
          try { ctx.drawImage(bmp, 0, 0, cv.width, cv.height); } finally { bmp.close?.(); } // release decoded pixels
          show(cv.toDataURL("image/jpeg", 0.85));
        }).catch(viaReader);
      }
    }
    void runRecognition(f); // never rejects: failures become a visible error for the current request
  };

  const layoutStale = comps.some((c) => { const o = sample.components.find((x) => x.id === c.id); return !o || o.nodes[0] !== c.nodes[0] || o.nodes[1] !== c.nodes[1]; });
  const allNodes = [...new Set(comps.flatMap((c) => c.nodes))].sort((a, b) => (a === GROUND ? -1 : b === GROUND ? 1 : a.localeCompare(b, "en", { numeric: true })));
  const steps = computeProgress({
    source,
    recognizing: rec.phase === "running",
    needsCorrection: !!(hasErrors(issues) || flagged.length || ambiguous.length),
    verdict,
  });

  return (
    <div className="app">
      <header className="top">
        <a className="brand" href="#/" aria-label="Spectral home">
          <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true"><path d="M6 26V13a10 10 0 0 1 20 0v13l-3.3-2.4-3.4 2.4-3.3-2.4-3.3 2.4-3.4-2.4Z" className="logo" /><circle cx="12.5" cy="13" r="1.8" className="logoeye" /><circle cx="19.5" cy="13" r="1.8" className="logoeye" /></svg>
          <span className="word">Spectral</span>
        </a>
        <ol className="steps" aria-label="Progress">
          {steps.map((step, i) => {
            const { label, status, mark } = step;
            const isCurrent = status === "current";
            const cls = status === "done" ? "done"
              : status === "skipped" ? "skip"
              : isCurrent ? "now"
              : status === "checked" ? "checked"
              : "";
            // Badge: skipped → "–", done → "✓", checked → verdict mark, current/future → number
            let badge: React.ReactNode;
            if (status === "skipped") {
              badge = "–";
             
            } else if (status === "done") {
              badge = "✓";
             
            } else if (status === "checked") {
              if (mark === "correct") { badge = "✓"; }
              else if (mark === "incorrect") { badge = "✗"; }
              else { badge = "!"; }
            } else {
              badge = i + 1;
             
            }
            // Accessible label for the full <li>: describes step, status, and reason for skipped steps.
            let liLabel: string | undefined;
            if (status === "skipped") {
              liLabel = `${label}: skipped, built-in sample`;
            } else if (status === "done") {
              liLabel = `${label}: done`; // the ✓ badge is aria-hidden, so the status must be in the name (Claude review fix)
            } else if (status === "checked") {
              if (mark === "correct") liLabel = `Check: correct`;
              else if (mark === "incorrect") liLabel = `Check: incorrect`;
              else liLabel = `Check: verdict withheld`;
            }
            return (
              <li key={label} className={cls} aria-current={isCurrent || status === "checked" ? "step" : undefined} data-mark={status === "checked" ? mark : undefined} aria-label={liLabel}>
                <span className="n" aria-hidden="true">{badge}</span>{label}
              </li>
            );
          })}
        </ol>
        <label className="samplepick">
          <span className="sr">Sample circuit</span>
          <select id="sample" value={sampleKey} onChange={(e) => loadSample(e.target.value)}>
            {SAMPLES.map((s) => <option key={s.key} value={s.key}>{s.title}</option>)}
          </select>
        </label>
      </header>

      <p className="notice">{source === "live"
        ? <>Prototype. This circuit was read from your photo by the <b>live vision provider</b>. It can be wrong: check every part and wire before trusting a result. Simulation, checks and netlist are computed here.</>
        : <>Prototype. Test providers are <b>mocks</b> that return fixed data; <b>Live</b> needs the Spectral server. Simulation, checks and netlist are computed live.</>}</p>
      <p className="modeline" data-mode={liveStatus === "checking" ? "checking" : liveStatus === "no-server" ? "static" : liveStatus === "locked" ? "locked" : ngspiceVersion ? "server-ngspice" : "server-browser"}>
        {liveStatus === "checking" ? <>Looking for the Spectral server…</>
          : liveStatus === "no-server" ? <><b>Preview mode</b> (no Spectral server): circuits simulate in your browser. No ngspice cross-check and no photo reading here.</>
          : liveStatus === "locked" ? <><b>Server mode, locked</b>: browser simulation works now; unlock with the passcode to use {ngspiceVersion ?? "ngspice"} and photo reading.</>
          : <><b>Server mode</b>: browser simulation{ngspiceVersion ? <>, cross-checked by native <b>{ngspiceVersion}</b> before grading</> : <>; ngspice is not installed on this server, so there is no cross-check</>}. Photo reading is {liveStatus === "ready" ? <b>on (live vision calls)</b> : <>off (no vision key)</>}.</>}
      </p>

      <main className="grid">
        <section className="canvas" aria-label="Circuit canvas">
          <div className="canvasbar">
            <div className="titleblock">
              <h1 tabIndex={-1}>{source === "live" ? "Your circuit" : sample.title}</h1>
              <p className="muted">{source === "live" ? "Live reading of your photo" : source === "mock" && photo ? "Mock result: the built-in sample, not your photo" : sample.course} · {comps.length} parts · {flagged.length ? `${flagged.length} to confirm` : "all confirmed"}</p>
              {source !== "live" && !photo && sample.tryThis && (
                <details className="trythis" open>
                  <summary>Try this</summary>
                  <ol>{sample.tryThis.map((t) => <li key={t}>{t}</li>)}</ol>
                </details>
              )}
            </div>
            <div className="seg" role="radiogroup" aria-label="Layer">
              {(["sketch", "both", "schematic"] as const).map((l) => (
                <button key={l} role="radio" aria-checked={layer === l} className={layer === l ? "on" : ""} onClick={() => setLayer(l)}>
                  {l === "both" ? "Overlay" : l[0].toUpperCase() + l.slice(1)}
                </button>
              ))}
            </div>
          </div>
          {photo && source !== "live" && rec.phase !== "running" && (
            <div className="photonote" role="status">
              <img src={photo} alt="Your uploaded photo" />
              <div>
                <p><b>Photo received, but not read.</b> {source === "mock"
                  ? "This preview has no recognizer connected, so the mock provider returned the built-in RC sketch. The circuit below is that sample, not your drawing."
                  : "It wasn't turned into a circuit (see the message below); the circuit shown is still the sample."}</p>
                <p className="small muted">To read your own drawing, run Spectral with its server and pick <b>Live</b> as the provider.</p>
                <button type="button" className="ghostbtn sm" onClick={clearPhoto}>Dismiss</button>
              </div>
            </div>
          )}
          <div className="board"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files[0]); }}>
            <Schematic ref={schem} sample={sample} comps={comps} layer={layer} selected={selected}
              problemIds={problemIds} problemNodes={problemNodes} probes={probes}
              probeValue={vAt} currentOf={iAt} onSelect={setSelected} onProbe={toggleProbe}
              photo={source === "live" ? photo : null} bornKey={bornKey} trust={verifyNow.state === "done" && verifyNow.agrees ? "verified" : disputed ? "disputed" : null}
              detections={source === "live" && detections ? { ...detections, flagged: new Set(flagged.map((f) => f.id)) } : null} />
            <div className="zoomctl" role="group" aria-label="Zoom">
              <button onClick={() => schem.current?.zoomBy(1.5)} aria-label="Zoom in">+</button>
              <button onClick={() => schem.current?.zoomBy(1 / 1.5)} aria-label="Zoom out">−</button>
              <button onClick={() => schem.current?.fit()} aria-label="Fit to screen">Fit</button>
            </div>
            {layoutStale && source !== "live" && (
              <div className="stale" role="note">Connections were edited. The drawing shows the original layout; simulation and checks use the parts list.
                <button className="link" onClick={() => setTab("parts")}>Open parts list</button></div>
            )}
            {rec.phase === "running" && (
              <div className="recpanel" role="status" aria-live="polite" aria-busy="true">
                <h2>Reading the drawing</h2>
                <p className="muted small">{rec.provider}</p>
                <ol className="recstages">
                  {STAGES.map(([k, label]) => {
                    const idx = STAGES.findIndex(([x]) => x === rec.stage), me = STAGES.findIndex(([x]) => x === k);
                    return <li key={k} className={me < idx ? "done" : me === idx ? "now" : ""}><i aria-hidden="true" />{label}</li>;
                  })}
                </ol>
                <div className="recfoot">
                  <span className="mono">{(elapsed / 1000).toFixed(1)} s</span>
                  <button className="ghostbtn" onClick={() => abortRef.current?.abort()}>Cancel</button>
                </div>
              </div>
            )}
            {rec.phase === "error" && (
              <div className="recpanel err" role="alert">
                <h2>{({ TIMEOUT: "Recognition timed out", CANCELLED: "Cancelled", PROVIDER_ERROR: "Recognition service failed", SCHEMA_INVALID: "Recognition result was malformed", EMPTY_RESULT: "No circuit found", INPUT_INVALID: "Can't use this file", CONVERSION_FAILED: "Couldn't build the circuit" } as Record<string, string>)[rec.outcome.error.code]}</h2>
                <p>{rec.outcome.error.message}</p>
                {rec.outcome.error.issues && <details><summary>{rec.outcome.error.issues.length} schema problem{rec.outcome.error.issues.length > 1 ? "s" : ""}</summary><ul className="mono small">{rec.outcome.error.issues.slice(0, 8).map((i, k) => <li key={k}>{i.path}: {i.message}</li>)}</ul></details>}
                <p className="muted small">Nothing was changed. Code {rec.outcome.error.code} · {rec.outcome.provider} · {(rec.outcome.durationMs / 1000).toFixed(1)} s</p>
                <div className="recactions">
                  {rec.outcome.error.retryable && <button type="button" className="upload" onClick={openPicker}><span>Try another photo</span></button>}
                  <button className="ghostbtn" onClick={() => { setRec({ phase: "idle" }); setTab("parts"); }}>Enter parts by hand</button>
                  <button className="ghostbtn" onClick={() => setRec({ phase: "idle" })}>Keep current circuit</button>
                </div>
              </div>
            )}
            <div className="titleblk" aria-label="Sheet information">
              <div><span>Source</span><b>{source === "live" ? "your photo" : source === "mock" ? "mock provider" : photo ? "your photo (not read)" : "sample sketch"}</b></div>
              <div><span>Recognition</span><b>{source === "live" ? "live (check it)" : source === "mock" ? "mock data" : "sample data"}</b></div>
              <div><span>Engine</span><b>preview MNA{verifyNow.state === "done" ? (verifyNow.agrees ? " · ngspice ✓" : " · ngspice ✗") : disputed ? " · ngspice ✗" : ""}</b></div>
            </div>
          </div>
          <div className="canvasfoot">
            <input ref={fileRef} type="file" accept="image/*" id="photo" className="fileinput" tabIndex={-1} aria-hidden="true" aria-label="Choose a circuit photo"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; onFile(f); }} />
            <button type="button" className="upload" onClick={openPicker} disabled={rec.phase === "running"} aria-describedby="uploadhint">
              <span>Upload a photo</span>
            </button>
            <p id="uploadhint" className="uploadhint small">{PROVIDERS[providerKey].live
              ? "Your photo is read by the Spectral server."
              : "No recognizer here: your photo is shown, not read. Use a sample or enter parts by hand."}
              {EMBEDDED && STANDALONE_URL && <> <a href={STANDALONE_URL} target="_blank" rel="noopener noreferrer">Upload not opening? Open in your browser</a>{STANDALONE_NOTE}</>}</p>
            {pickerIssue && (
              <div className="pickerissue" role="alert">
                <p><b>No file picker opened.</b> {EMBEDDED ? "The app showing this page may not allow choosing files here." : "Your browser didn't open a file picker."} You can still continue:</p>
                {STANDALONE_URL && <p className="small muted">“Open in your browser” opens this page in a separate browser such as Chrome, where photo pickers normally work{STANDALONE_NOTE}. If it opens the same app again, copy the link into Chrome.</p>}
                <div className="recactions">
                  {STANDALONE_URL && <a className="ghostbtn" href={STANDALONE_URL} target="_blank" rel="noopener noreferrer">Open in your browser</a>}
                  <button type="button" className="ghostbtn" onClick={() => { setPickerIssue(false); loadSample("rc"); }}>Use the sample circuit</button>
                  <button type="button" className="ghostbtn" onClick={() => { setPickerIssue(false); setTab("parts"); }}>Enter parts by hand</button>
                  <button type="button" className="ghostbtn" onClick={() => setPickerIssue(false)}>Dismiss</button>
                </div>
              </div>
            )}
            <label className="provpick">
              <span className="small muted">Test provider</span>
              <select id="provider" value={providerKey} onChange={(e) => { userChoseProvider.current = true; setProviderKey(e.target.value); }}>
                {Object.entries(PROVIDERS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </label>
            {PROVIDERS[providerKey].live && (
              <p className="privacy small" role="note">Live: your photo is sent to the Spectral server and to the vision provider (Anthropic) to be read. Location data is removed first; Spectral doesn't store the photo.{" "}
                <b className={`lstat ${liveStatus}`}>{({ checking: "Checking the server…", ready: "Server ready.", locked: "This server needs the access passcode.", "not-configured": "The server is running but has no vision key configured.", "no-server": "No recognition server here (this preview has none)." } as const)[liveStatus]}</b></p>
            )}
            {PROVIDERS[providerKey].live && liveStatus === "locked" && <Unlock onDone={refreshHealth} />}
            {photo
              ? <span className="muted small">{source === "live" ? "Boxes show where each part was read. Tap one to check it." : "Your photo is shown for reference only; mock providers don't read it."} {source !== "live" && <button className="link" onClick={clearPhoto}>Remove photo</button>}</span>
              : <span className="muted small">Tap a part to inspect it, tap a wire to probe it. Pinch or Ctrl+scroll to zoom, drag to pan.</span>}
            <span className="status" data-ok={result.ok}>
              {result.ok ? `Simulated in ${ms.toFixed(1)} ms` : `Not simulated: ${result.error.code.replace("_", " ").toLowerCase()}`}
            </span>
          </div>
        </section>

        <aside className="side">
          {(ambiguous.length > 0 || unsupported.length > 0 || recDoubts.length > 0 || qualityWarnings.length > 0) && (
            <section className="card ask" aria-label="Questions about the drawing">
              <h2>Check the drawing</h2>
              {ambiguous.map((pair) => (
                <div key={pair.join("-")} className="askrow">
                  <p>Do the wires at <b className="mono">{pair[0]}</b> and <b className="mono">{pair[1]}</b> connect, or just cross?</p>
                  <div className="chips">
                    <button className="fixchip" onClick={() => resolveJunction(pair, true)}><b>Connected</b><small>dot / junction</small></button>
                    <button className="fixchip" onClick={() => resolveJunction(pair, false)}><b>Just crossing</b><small>no connection</small></button>
                  </div>
                </div>
              ))}
              {unsupported.length > 0 && <p className="warn small">Can't simulate yet: {unsupported.map((u) => `${u.id} (${u.kind})`).join(", ")}. Answers won't be graded for this circuit.</p>}
              {qualityWarnings.length > 0 && <ul className="small qual">{qualityWarnings.map((w) => <li key={w}>{w}</li>)}</ul>}
              {recDoubts.length > 0 && (
                <div className="doubts">
                  <ul className="small">{recDoubts.map((d) => <li key={d}>{d}</li>)}</ul>
                  {doubtsAck ? <p className="muted small">Checked by you.</p> : <button className="ghostbtn ack" onClick={() => setDoubtsAck(true)}>I've checked these against my drawing</button>}
                </div>
              )}
            </section>
          )}

          <section className="card inspector" aria-label="Inspector" ref={inspectorRef}>
            {sel ? <Inspector c={sel} flagged={flagged.includes(sel)} doubt={doubts.find((d) => d.id === sel.id)}
              queue={doubts.map((d) => d.id)} onGo={setSelected} unit={task.question.unit} v={(vAt(sel.nodes[0]) ?? NaN) - (vAt(sel.nodes[1]) ?? NaN)} i={iAt(sel.id)}
              onPatch={(p, tap) => edit(sel.id, p, tap)} onRemove={() => remove(sel.id)} onClose={() => setSelected(null)} />
              : (
                <div>
                  <h2 tabIndex={-1}>{flagged.length ? `${flagged.length} reading${flagged.length > 1 ? "s" : ""} to confirm` : "Circuit confirmed"}</h2>
                  {flagged.length ? (
                    <ol className="flaglist">
                      {doubts.map((d) => {
                        const f = comps.find((c) => c.id === d.id)!;
                        return (
                          <li key={f.id}><button onClick={() => setSelected(f.id)}>
                            <b>{f.label}</b><span>read as “{f.recog.readAs}”</span>
                            <span className="impact">{impactText(d.impact)}</span>
                          </button></li>
                        );
                      })}
                    </ol>
                  ) : (
                    <div className="done">
                      <p>{taps ? `Resolved in ${taps} tap${taps > 1 ? "s" : ""}.` : "Nothing needed confirming."} Answer checking is unlocked.</p>
                      <button className="primary" onClick={() => ansInput.current?.focus()}>Check an answer</button>
                    </div>
                  )}
                </div>
              )}
            <div className="tapline">
              <span>Correction taps: <b>{taps}</b></span>
              <button className="ghostbtn" onClick={undo} disabled={!history.length}>Undo</button>
            </div>
          </section>

          {issues.length > 0 && (
            <section className="card" aria-label="Circuit checks" aria-live="polite">
              <h2>Circuit checks</h2>
              {!hasErrors(issues) && warningKey && (
                warningsAcknowledged
                  ? <p className="muted small">Warnings checked by you.</p>
                  : <button className="ghostbtn ack" onClick={() => setAckKey(warningKey)}>I've checked {issues.length > 1 ? "these" : "this"}: it's how the circuit is drawn</button>
              )}
              <ul className="issues">
                {issues.map((i, k) => (
                  <li key={k} className={i.severity}>
                    <button onClick={() => { if (i.componentIds[0]) { setSelected(i.componentIds[0]); schem.current?.focusPart(i.componentIds[0]); } }}>
                      {i.message}{i.componentIds[0] && <span className="show">Show</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className={`card check${disputed ? " disputed" : ""}`} aria-label="Answer check">
            <h2>Check an answer</h2>
            {disputed && <DisagreeBanner verify={verifyNow} analysis={task.analysis.type} onReview={() => setTab("parts")} onRerun={runVerify} />}
            {source === "live" ? (
              <label className="livenode">DC voltage at node{" "}
                <select id="livenode" value={liveNode} onChange={(e) => { setLiveNode(e.target.value); setVerdict(null); }}>
                  {allNodes.filter((n) => n !== GROUND).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
                <span className="muted small"> (a photo has no question; pick the node you solved for)</span>
              </label>
            ) : <p>{task.question.prompt}</p>}
            <form className="answer" onSubmit={(e) => { e.preventDefault(); check(); }}>
              <label htmlFor="ans" className="sr">Your answer in {task.question.unit}</label>
              <input id="ans" ref={ansInput} inputMode="decimal" value={answer} onChange={(e) => { setAnswer(e.target.value); setVerdict(null); }} placeholder="e.g. 3.9" />
              <span className="unit">{task.question.unit}</span>
              <button type="submit" className="primary" disabled={grading}>{grading ? "Cross-checking…" : "Check"}</button>
            </form>
            <div aria-live="polite">
              {verdict && verdict.kind === "withheld" && (
                <div className="verdict hold" role="status">
                  <b>Not judging yet.</b>
                  <ul>{verdict.reasons.map((r) => <li key={r.code}>{r.message}</li>)}</ul>
                </div>
              )}
              {verdict && verdict.kind === "invalid_input" && <p className="verdict bad" role="status">{verdict.message}</p>}
              {verdict && (verdict.kind === "correct" || verdict.kind === "close" || verdict.kind === "incorrect") && (
                <p className={`verdict ${({ correct: "good", close: "near", incorrect: "bad" } as const)[verdict.kind]}`} role="status">{verdict.message}</p>
              )}
            </div>
            <EngineCheck version={ngspiceVersion} serverState={liveStatus} verify={verifyNow} onRun={runVerify} disabled={!result.ok || grading} locked={serverLocked} onUnlocked={refreshHealth} unlockShownElsewhere={!!PROVIDERS[providerKey].live && liveStatus === "locked"} />
            <p className="muted small">Graded by the shared core rule: any doubt means no verdict. The reference value comes from the in-browser preview solver{verifyNow.state === "done" && verifyNow.agrees ? `, cross-checked against native ${verifyNow.version}` : requireAgreement ? "; with ngspice available, Check cross-checks first and withholds if the engines disagree" : ngspiceVersion && serverLocked ? "; not cross-checked (unlock the server to use ngspice)" : "; no second engine here, so it is not cross-checked"}.</p>
          </section>

          <section className="card" aria-label="Why">
            <h2>Why it behaves this way</h2>
            <p>{layoutStale ? "The connections were edited, so this explanation (written for the drawn circuit) no longer applies. Use the probes and the Values tab instead." : explain(sample.key, comps)}</p>
            <p className="muted small">Template text filled with live values; no AI model is connected.</p>
          </section>
        </aside>

        <section className="results" aria-label="Results">
          <div className="tabs" role="tablist">
            {([["wave", task.analysis.type === "tran" ? "Waveforms" : "Node voltages"], ["values", "Values"], ["parts", "Parts list"], ["netlist", "Netlist"]] as const).map(([k, label]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{label}</button>
            ))}
            <div className="legend">
              {probes.map((p) => (
                <button key={p.node} className="chip" style={{ color: p.color }} onClick={() => toggleProbe(p.node)} aria-label={`Remove probe ${p.node}`}>
                  <i />{p.node === "0" ? "gnd" : p.node}<span aria-hidden="true">×</span>
                </button>
              ))}
              <label className="addprobe"><span className="sr">Add a probe</span>
                <select value="" onChange={(e) => e.target.value && toggleProbe(e.target.value)}>
                  <option value="">+ probe</option>
                  {allNodes.filter((n) => !probes.some((p) => p.node === n)).map((n) => <option key={n} value={n}>{n === GROUND ? "gnd" : n}</option>)}
                </select>
              </label>
              {tNow !== null && <span className="tnow">t = {formatSI(tNow, "s")}</span>}
            </div>
          </div>
          <div className="panel">
            {tab === "parts" ? (
              <PartsEditor comps={comps} nodes={allNodes}
                onChange={(next) => { setHistory((h) => [...h.slice(-30), comps]); setComps(next); setTaps((t) => t + 1); setVerdict(null); }} />
            ) : !result.ok && tab !== "netlist" ? (
              <div className="failbox"><b>Simulation stopped.</b> {result.error.message} Fix the items under Circuit checks, or press Undo.</div>
            ) : tab === "wave" ? (
              result.ok && result.type === "tran" ? (
                <WaveformPlot time={result.time} cursor={Math.min(cursor, result.time.length - 1)} onCursor={setCursor}
                  series={probes.filter((p) => result.voltages[p.node]).map((p) => ({ probe: p, values: result.voltages[p.node] }))} />
              ) : result.ok && result.type === "op" ? (
                <Bars values={result.voltages} probes={probes} onProbe={toggleProbe} />
              ) : null
            ) : tab === "values" ? (
              <ValuesTable comps={comps} vAt={vAt} iAt={iAt} />
            ) : (
              <div className="netlist">
                <div className="nlbar">
                  <span className="muted small">{netlist.ok ? "Generated SPICE netlist (ngspice syntax)" : "No netlist: the circuit has errors"}</span>
                  {netlist.ok && <button className="ghostbtn" onClick={() => navigator.clipboard?.writeText(netlist.text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => {})}>{copied ? "Copied" : "Copy"}</button>}
                </div>
                <pre><code>{netlist.text}</code></pre>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

type Health = { ok: true; configured: boolean; authRequired?: boolean; authenticated?: boolean; ngspice?: string | null };
type VerifyState = { state: "idle" } | { state: "running"; key: string } | { state: "error"; key: string; native: boolean; message: string }
  | { state: "done"; key: string; agrees: boolean; version: string; maxRelDiff: number | null; ms: number; note: string };

/** V6: shown above the answer box whenever the two engines disagree (or ngspice failed). */
function DisagreeBanner({ verify, analysis, onReview, onRerun }: { verify: VerifyState; analysis: "op" | "tran"; onReview: () => void; onRerun: () => void }) {
  const failed = verify.state === "error";
  const diff = verify.state === "done" && verify.maxRelDiff != null ? ` (${(verify.maxRelDiff * 100).toPrecision(2)}% apart)` : "";
  return (
    <div className="enginealert" role="alert">
      <p className="dtitle"><span aria-hidden="true">⚠</span> {failed ? "ngspice couldn't simulate this circuit" : "The two simulators disagree"}{diff}</p>
      <p>Spectral solved this circuit twice: in your browser, and with ngspice on the server. {failed ? "ngspice stopped with an error while the browser solver did not," : "They got different numbers,"} so <b>grading is paused</b>: neither result is trustworthy enough to mark your answer.</p>
      <p className="small">Usual causes: {analysis === "tran" ? "a time step too coarse for a fast edge, " : ""}an extreme part value (e.g. 1 mΩ next to 1 MΩ), or a part read with the wrong value or unit. {verify.state === "error" ? verify.message : verify.state === "done" ? verify.note : ""}</p>
      <div className="dact"><button className="ghostbtn" onClick={onReview}>Review parts</button><button className="ghostbtn" onClick={onRerun}>Run cross-check again</button></div>
    </div>
  );
}

/** Native SPICE cross-check: runs the same circuit in real ngspice on the server and compares. */
function EngineCheck({ version, serverState, verify, onRun, disabled, locked, onUnlocked, unlockShownElsewhere }: { version: string | null; serverState: string; verify: VerifyState; onRun: () => void; disabled: boolean; locked: boolean; onUnlocked: () => void; unlockShownElsewhere: boolean }) {
  if (version && locked) {
    return <div className="engine small"><p className="muted">{version} is available on this server after you enter the access passcode{unlockShownElsewhere ? " (above)" : ""}.</p>{!unlockShownElsewhere && <Unlock onDone={onUnlocked} idSuffix="eng" />}</div>;
  }
  if (!version) {
    return <p className="engine off small" role="note"><span className="eng-dot" aria-hidden="true" />
      {serverState === "checking" ? "Looking for the native SPICE engine…" : serverState === "no-server" ? "Native ngspice cross-check needs the Spectral server (this preview has none)." : "The server has no native ngspice installed."}</p>;
  }
  return (
    <div className="engine small" aria-live="polite">
      {verify.state === "done" ? (
        <p className={`stamp ${verify.agrees ? "agree" : "disagree"}`} role="status">
          <b>{verify.agrees ? "✓ Engines agree" : "✗ Engines disagree"}</b>
          <span>{verify.version} · max difference {verify.maxRelDiff === null ? "—" : verify.maxRelDiff >= 1e-3 ? `${(verify.maxRelDiff * 100).toPrecision(2)} %` : verify.maxRelDiff.toExponential(1)} · {Math.round(verify.ms)} ms</span>
        </p>
      ) : verify.state === "error" ? (
        <p className="stamp disagree" role="alert"><b>Cross-check failed</b><span>{verify.message}</span></p>
      ) : null}
      <button className="ghostbtn" onClick={onRun} disabled={disabled || verify.state === "running"}>
        {verify.state === "running" ? "Running ngspice…" : verify.state === "done" ? "Run again" : `Cross-check with ${version}`}
      </button>
    </div>
  );
}

/** Passcode prompt for a server that protects the paid recognition endpoint. */
function Unlock({ onDone, idSuffix = "" }: { onDone: () => void; idSuffix?: string }) {
  const [pass, setPass] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg("");
    try {
      const r = await fetch("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ passcode: pass }), credentials: "same-origin" });
      const j = await r.json().catch(() => null);
      if (r.ok) { setPass(""); onDone(); } else setMsg(j?.error?.message ?? `HTTP ${r.status}`);
    } catch { setMsg("The Spectral server can't be reached."); }
    setBusy(false);
  };
  return (
    <form className="unlock" onSubmit={submit} aria-label="Unlock live recognition">
      <label htmlFor={`passcode${idSuffix}`} className="small">Access passcode</label>
      <input id={`passcode${idSuffix}`} type="password" autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} minLength={8} required />
      <button type="submit" className="primary" disabled={busy || pass.length < 8}>{busy ? "Checking…" : "Unlock"}</button>
      {msg && <p className="err small" role="alert">{msg}</p>}
    </form>
  );
}

function impactText(x: number): string {
  if (x < 0.005) return "doesn't change the answer";
  return `changes the answer by up to ${x >= 0.995 ? ">99" : Math.round(x * 100)}%`;
}

function Inspector({ c, flagged, doubt, queue, onGo, unit, v, i, onPatch, onRemove, onClose }: {
  c: PlacedComponent; flagged: boolean; doubt?: Doubt; queue: string[]; onGo: (id: string) => void; unit: string; v: number; i: number | null;
  onPatch: (p: Partial<PlacedComponent>, tap?: boolean) => void; onRemove: () => void; onClose: () => void;
}) {
  const passive = c.kind === "R" || c.kind === "C" || c.kind === "L";
  const level = c.wave?.type === "dc" ? c.wave.value : c.wave?.type === "pulse" ? c.wave.v2 : c.wave?.type === "sin" ? c.wave.va : 0;
  const [text, setText] = useState("");
  useEffect(() => setText(passive ? valueText(c).replace(/\s/g, "").replace("Ω", "").replace("µ", "u") : String(level)), [c.id, c.value, c.kind, level]);
  const parsed = parseValueDetailed(text.replace(/(Ω|ohm|F|H|V)$/i, ""));
  const commit = () => {
    if (!parsed || (passive && parsed.value <= 0)) return;
    if (passive) { if (parsed.value !== c.value) onPatch({ value: parsed.value, confirmed: true }); return; }
    const w = c.wave!;
    const nw = w.type === "dc" ? { ...w, value: parsed.value } : w.type === "pulse" ? { ...w, v2: parsed.value } : { ...w, va: parsed.value };
    if (parsed.value !== level) onPatch({ wave: nw, confirmed: true });
  };
  const pct = Math.round(c.recog.confidence * 100);
  return (
    <div>
      <div className="insphead">
        <h2 tabIndex={-1}>{c.label} <span className="kind">{KIND_NAME[c.kind]}</span></h2>
        <button className="ghostbtn" onClick={onClose} aria-label="Close inspector">Done</button>
      </div>
      <div className="conf-row">
        <div className="meter" aria-label={`Recognizer confidence ${pct} percent, sample data`}><i style={{ width: `${pct}%` }} className={pct < 80 ? "low" : ""} /></div>
        <span className="small">{pct}% sure · read as “{c.recog.readAs}”{c.confirmed && pct < 80 ? <b className="okmark"> · confirmed by you</b> : null}</span>
      </div>
      {flagged && queue.length > 0 && (
        <div className="queue">
          <span>Reading {queue.indexOf(c.id) + 1} of {queue.length}</span>
          <span className="qdots" aria-hidden="true">{queue.map((id) => <i key={id} className={id === c.id ? "on" : ""} />)}</span>
          {queue.length > 1 && <button className="ghostbtn sm" onClick={() => onGo(queue[(queue.indexOf(c.id) + 1) % queue.length])}>Skip</button>}
        </div>
      )}
      {flagged && c.recog.alternatives && (
        <div className="fix">
          <p className="small">Which did the student draw? {doubt && <span className="impact">This {impactText(doubt.impact)}.</span>}</p>
          <div className="chips">
            {c.recog.alternatives.map((a) => {
              const ans = doubt?.alts.find((x) => x.label === a.label)?.answer;
              return (
                <button key={a.label} className="fixchip" onClick={() => onPatch({ ...a.patch, confirmed: true })}>
                  <b>{a.label}</b>
                  {ans !== undefined && <small>answer {ans === null ? "—" : formatSI(ans, unit)}</small>}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {passive && (
        <div className="seg kindseg" role="radiogroup" aria-label="Component type">
          {(["R", "C", "L"] as const).map((k) => (
            <button key={k} role="radio" aria-checked={c.kind === k} className={c.kind === k ? "on" : ""}
              onClick={() => c.kind !== k && onPatch({ kind: k, value: DEFAULT_VALUE[k], confirmed: true })}>{KIND_NAME[k]}</button>
          ))}
        </div>
      )}
      <label className="field" htmlFor="val">{passive ? "Value" : c.wave?.type === "pulse" ? "High level (V)" : c.wave?.type === "sin" ? "Amplitude (V)" : "Voltage (V)"}</label>
      <div className="valrow">
        <input id="val" value={text} onChange={(e) => setText(e.target.value)} onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && commit()} aria-invalid={!parsed} spellCheck={false} />
        {flagged && <button className="ghostbtn" onClick={() => onPatch({ confirmed: true })}>Looks right</button>}
      </div>
      {!parsed && <p className="err small">Not a SPICE number. Try 4.7k, 10u or 1meg.</p>}
      {parsed?.ambiguousMega && <p className="warn small">SPICE reads “M” as milli. For mega, write “meg”.</p>}
      <dl className="readout">
        <div><dt>Across</dt><dd>{Number.isFinite(v) ? formatSI(v, "V") : "—"}</dd></div>
        <div><dt>Through</dt><dd>{i !== null && Number.isFinite(i) ? formatSI(i, "A") : "—"}</dd></div>
        <div><dt>Power</dt><dd>{i !== null && Number.isFinite(v * i) ? formatSI(v * i, "W") : "—"}</dd></div>
      </dl>
      <button className="danger" onClick={onRemove}>Remove {c.label} (it isn’t in the drawing)</button>
    </div>
  );
}

function Bars({ values, probes, onProbe }: { values: Record<string, number>; probes: Probe[]; onProbe: (n: string) => void }) {
  const entries = Object.entries(values).filter(([n]) => n !== "0");
  const max = Math.max(...entries.map(([, v]) => Math.abs(v)), 1e-12);
  return (
    <div className="bars">
      {entries.map(([n, v]) => {
        const p = probes.find((x) => x.node === n);
        return (
          <button key={n} className="bar" onClick={() => onProbe(n)} aria-label={`Node ${n}: ${formatSI(v, "V")}${p ? ", probed" : ""}`}>
            <span className="bn">{n}</span>
            <span className="bt"><i style={{ width: `${(Math.abs(v) / max) * 100}%`, background: p?.color }} /></span>
            <span className="bv">{formatSI(v, "V")}</span>
          </button>
        );
      })}
    </div>
  );
}

function ValuesTable({ comps, vAt, iAt }: { comps: PlacedComponent[]; vAt: (n: string) => number | null; iAt: (id: string) => number | null }) {
  return (
    <div className="scroll">
      <table className="vt">
        <thead><tr><th>Part</th><th>Value</th><th className="num">Across</th><th className="num">Through</th><th className="num">Power</th></tr></thead>
        <tbody>
          {comps.map((c) => {
            const v = (vAt(c.nodes[0]) ?? NaN) - (vAt(c.nodes[1]) ?? NaN);
            const i = iAt(c.id) ?? NaN;
            return (
              <tr key={c.id}>
                <td>{c.label}</td><td>{valueText(c)}</td>
                <td className="num">{Number.isFinite(v) ? formatSI(v, "V") : "—"}</td>
                <td className="num">{Number.isFinite(i) ? formatSI(i, "A") : "—"}</td>
                <td className="num">{Number.isFinite(v * i) ? formatSI(v * i, "W") : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function explain(key: string, comps: PlacedComponent[]): string {
  const g = (id: string) => comps.find((c) => c.id === id);
  if (key === "rc") {
    const r1 = g("R1"), c1 = g("C1"), r2 = g("R2");
    if (!r1 || !c1 || !r2 || r1.kind !== "R" || c1.kind !== "C" || r2.kind !== "R") return "Change the parts back to R1, C1 and R2 to see the RC explanation.";
    const ratio = r2.value! / (r1.value! + r2.value!);
    const rth = (r1.value! * r2.value!) / (r1.value! + r2.value!);
    return `When the input steps to 5 V, the capacitor charges toward R2/(R1+R2) × 5 V = ${formatSI(5 * ratio, "V")}. The time constant is (R1‖R2)·C1 = ${formatSI(rth * c1.value!, "s")}, so it is about 95% settled after 3 time constants.`;
  }
  const [r1, r2, r3, r4] = ["R1", "R2", "R3", "R4"].map((id) => g(id)?.value ?? NaN);
  const left = r1 / r2, right = r3 / r4;
  return Math.abs(left - right) / right < 1e-6
    ? `R1/R2 = R3/R4 = ${left.toPrecision(3)}, so the bridge is balanced: nodes a and b sit at the same voltage and no current flows through R5.`
    : `R1/R2 = ${left.toPrecision(3)} but R3/R4 = ${right.toPrecision(3)}, so the bridge is unbalanced and current flows through R5 from the higher node to the lower one.`;
}
