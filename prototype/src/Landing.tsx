// Spectral landing page (V7) — authored by Claude; direction agreed with ChatGPT in issue #1.
// One orchestrated moment: the stage. Pencil sketch → a scan resolves ink over it (with the
// sample's real low-confidence readings) → corrections → the transient plays back: probe readings
// and the scope cursor show core/solve() output AT EACH INSTANT, coming to rest at t = 3 ms.
// Nothing is typed in or tweened. Recognition here is a labelled demonstration. No network calls.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { solve, formatSI, type Circuit } from "../../core/src/index.ts";
import { SAMPLES, type PlacedComponent } from "./samples.ts";
import { Schematic, type Probe } from "./Schematic.tsx";

type Stage = 1 | 2 | 3;
const STAGES: Array<{ n: Stage; label: string; caption: string }> = [
  { n: 1, label: "Sketch", caption: "A pencil sketch of an RC low-pass filter. Demonstration: this is the built-in sample, not a live photo reading." },
  { n: 2, label: "Schematic", caption: "Spectral resolves the sketch into a schematic and marks the two readings it isn't sure about (C1 and R2) in coral." },
  { n: 3, label: "Probe", caption: "After two taps (C1 is a 1 µF capacitor, R2 is 4.7 kΩ) the circuit is simulated. Probes and scope replay the solver's result up to t = 3 ms." },
];
const T_REST = 3e-3; // the sample's homework question: voltage across R2 at t = 3 ms
const PLAY_MS = 2400;
const MINT = "#3EE6B4", VIOLET = "#9D8CFF";
const NONE = new Set<string>();
const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

function interp(time: number[], ys: number[] | undefined, t: number): number | null {
  if (!ys) return null;
  if (t <= time[0]) return ys[0];
  for (let i = 1; i < time.length; i++) if (time[i] >= t) { const f = (t - time[i - 1]) / (time[i] - time[i - 1]); return ys[i - 1] + f * (ys[i] - ys[i - 1]); }
  return ys[ys.length - 1];
}

/** The RC sample, before and after the two documented one-tap corrections, solved once. */
function useRcDemo() {
  return useMemo(() => {
    const sample = SAMPLES.find((s) => s.key === "rc")!;
    const raw: PlacedComponent[] = sample.components.map((c) => ({ ...c, nodes: [...c.nodes] as [string, string] }));
    const fixed: PlacedComponent[] = raw.map((c) => (c.id === "C1" ? { ...c, kind: "C", value: 1e-6, confirmed: true } : c.id === "R2" ? { ...c, value: 4.7e3, confirmed: true } : { ...c, confirmed: true }));
    const r = solve({ title: sample.title, components: fixed } as Circuit, sample.analysis);
    const tran = r.ok && r.type === "tran" ? r : null;
    return { sample, raw, fixed, tran, outRest: tran ? interp(tran.time, tran.voltages.out, T_REST) : null };
  }, []);
}

export function Landing() {
  const demo = useRcDemo();
  const [stage, setStage] = useState<Stage>(() => (reducedMotion() ? 3 : 1));
  const [tNow, setTNow] = useState(T_REST);
  const [playing, setPlaying] = useState(false);
  const [scanKey, setScanKey] = useState(0);
  const timers = useRef<number[]>([]);
  const raf = useRef(0);
  const howRef = useRef<HTMLElement>(null);

  const stopAll = () => { timers.current.forEach(clearTimeout); timers.current = []; cancelAnimationFrame(raf.current); };
  const play = () => {
    cancelAnimationFrame(raf.current);
    if (reducedMotion()) { setTNow(T_REST); setPlaying(false); return; }
    setPlaying(true); setTNow(0);
    const t0 = performance.now();
    const tick = (now: number) => {
      const f = Math.min(1, (now - t0) / PLAY_MS);
      // ease-out in wall-clock; sim time snapped to 10 µs so the time label (0.01 ms) and the readings
      // always refer to the same instant; every value shown is the solver's at that instant
      setTNow(Math.round(T_REST * (1 - (1 - f) ** 3) * 1e5) / 1e5);
      if (f < 1) raf.current = requestAnimationFrame(tick); else setPlaying(false);
    };
    raf.current = requestAnimationFrame(tick);
  };
  const go = (s: Stage, user = true) => {
    if (user) stopAll();
    setStage(s);
    if (s === 2) setScanKey((k) => k + 1);
    if (s === 3) play(); else { cancelAnimationFrame(raf.current); setPlaying(false); setTNow(T_REST); }
  };
  const sequence = () => {
    stopAll(); go(1, false);
    timers.current = [window.setTimeout(() => go(2, false), 900), window.setTimeout(() => go(3, false), 2500)];
  };
  // one orchestrated sequence (~5 s), played once; never loops
  useEffect(() => { if (!reducedMotion()) sequence(); return stopAll; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const vIn = demo.tran ? interp(demo.tran.time, demo.tran.voltages.in, tNow) : null;
  const vOut = demo.tran ? interp(demo.tran.time, demo.tran.voltages.out, tNow) : null;
  const probes: Probe[] = stage === 3 ? [{ node: "in", color: MINT }, { node: "out", color: VIOLET }] : [];
  const probeValue = (node: string) => (node === "out" ? vOut : node === "in" ? vIn : null);
  const sketch = useMemo(() => (
    <Schematic sample={demo.sample} comps={demo.raw} layer="sketch" selected={null} problemIds={NONE} problemNodes={NONE} probes={[]}
      probeValue={() => null} currentOf={() => null} onSelect={() => {}} onProbe={() => {}} photo={null} bornKey={0} detections={null} trust={null} />
  ), [demo]);

  return (
    <div className="landing">
      <header className="lp-top">
        <a className="lp-brand" href="#/" aria-label="Spectral home">
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><path d="M6 26V13a10 10 0 0 1 20 0v13l-3.3-2.4-3.4 2.4-3.3-2.4-3.3 2.4-3.4-2.4Z" className="logo" /><circle cx="12.5" cy="13" r="1.8" className="logoeye" /><circle cx="19.5" cy="13" r="1.8" className="logoeye" /></svg>
          <span className="word">Spectral</span>
        </a>
        <nav className="lp-nav" aria-label="Primary">
          <button type="button" className="lp-link" onClick={() => { howRef.current?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" }); howRef.current?.focus({ preventScroll: true }); }}>How it works</button>
          <a className="lp-btn lp-small" href="#/workspace"><span className="lp-long">Launch workspace</span><span className="lp-short">Open app</span></a>
        </nav>
      </header>

      <main>
        <section className="lp-hero" aria-labelledby="lp-title">
          <p className="lp-eyebrow">Kiroween 2026 · Frankenstein</p>
          <h1 id="lp-title" tabIndex={-1}>Bring your circuits to life.</h1>
          <p className="lp-lede">Turn a hand-drawn circuit into an editable schematic, explore its signals, and verify your answers with SPICE.</p>
          <div className="lp-ctas">
            <a className="lp-btn lp-primary" href="#/workspace">Launch Spectral</a>
            <a className="lp-btn lp-ghost" href="#/workspace/sample/rc">Try the sample circuit</a>
          </div>
          <p className="lp-fine lp-judge">Judging? <a href="#/workspace/sample/bridge">Open the Wheatstone bridge sample</a> to confirm a smudged resistor, edit another, and check your answer.</p>
          <p className="lp-fine">The samples run in your browser: no sign-in, no paid API calls. Reading your own photos needs the Spectral server and hasn't been tested live yet.</p>
        </section>

        <figure className="lp-blueprint" aria-labelledby="lp-cap">
          <div className="lp-sheet">
            <div className="lp-stages" role="group" aria-label="Demonstration steps">
              {STAGES.map((s) => (
                <button key={s.n} type="button" aria-pressed={stage === s.n} className={stage === s.n ? "on" : stage > s.n ? "done" : ""} onClick={() => go(s.n)}>
                  <span className="n" aria-hidden="true">{s.n}</span>{s.label}
                </button>
              ))}
              <button type="button" className="lp-replay" onClick={() => (reducedMotion() ? go(3) : sequence())}>Replay</button>
              <span className="lp-demo">Demo · sample sketch</span>
            </div>
            <div className={`lp-canvas stage-${stage}${playing ? " playing" : ""}`} inert>
              <div className="lp-layer lp-pencil-layer">{sketch}</div>
              {stage >= 2 && (
                <div className="lp-layer lp-ink-layer" key={scanKey}>
                  <Schematic sample={demo.sample} comps={stage === 3 ? demo.fixed : demo.raw} layer="schematic" selected={null}
                    problemIds={NONE} problemNodes={NONE} probes={probes} probeValue={probeValue}
                    currentOf={() => null} onSelect={() => {}} onProbe={() => {}} photo={null} bornKey={scanKey} detections={null} trust={null} signal={playing} />
                </div>
              )}
              {stage >= 2 && <span className="lp-scan" key={"scan" + scanKey} aria-hidden="true" />}
              {stage === 1 && <p className="lp-pencil" aria-hidden="true">your sketch</p>}
              {stage === 2 && <p className="lp-flagnote" aria-hidden="true">2 readings to confirm</p>}
            </div>
            {stage === 3 && demo.tran && <MiniScope time={demo.tran.time} vin={demo.tran.voltages.in} vout={demo.tran.voltages.out} tNow={tNow} vIn={vIn} vOut={vOut} outRest={demo.outRest} />}
          </div>
          <figcaption id="lp-cap" aria-live="polite"><b>Step {stage} of 3.</b> {STAGES[stage - 1].caption}</figcaption>
        </figure>

        <section className="lp-how" id="how" ref={howRef} tabIndex={-1} aria-labelledby="lp-how-h">
          <h2 id="lp-how-h">How it works</h2>
          <ol className="lp-steps">
            <li><span className="lp-n" aria-hidden="true">1</span><h3>Upload or choose a sample</h3><p>Start from a built-in sample, or photograph a circuit you drew. With the Spectral server, photo reading proposes parts, values and wires for you to confirm; it hasn't been tested live yet.</p></li>
            <li><span className="lp-n" aria-hidden="true">2</span><h3>Confirm uncertain parts</h3><p>Readings it isn't sure about are flagged, with one-tap alternatives that show the answer each would give. Review flagged uncertainties before simulating.</p></li>
            <li><span className="lp-n" aria-hidden="true">3</span><h3>Simulate and verify</h3><p>Touch any wire to probe it, scrub the waveform, then check your answer against the simulation.</p></li>
          </ol>
        </section>

        <section className="lp-trust" aria-labelledby="lp-trust-h">
          <div className="lp-trust-copy">
            <h2 id="lp-trust-h">Two engines. One verdict, or none.</h2>
            <p>With the Spectral server, your circuit is solved twice: instantly in your browser, and with <b>ngspice</b>, the Berkeley SPICE engine. A verified grade needs both to agree.</p>
            <p>If they disagree, if a reading is still unconfirmed, or if anything else is in doubt, it says <b>“Not judging yet”</b> and tells you why. It never gives a confident verdict on a circuit it isn't sure about.</p>
            <p className="lp-fine">Without the server (offline, or this preview), grades come from the browser solver alone and are labelled “not cross-checked”: useful, but unverified.</p>
          </div>
          <div className="lp-engines" aria-hidden="true">
            <div className="lp-lanes">
              <div className="lp-lane mint"><b>Preview solver</b><span>in your browser, instant</span></div>
              <div className="lp-lane violet"><b>ngspice</b><span>on the server, reference</span></div>
            </div>
            <svg className="lp-merge" viewBox="0 0 100 120" preserveAspectRatio="none"><path className="m" d="M0 30 C50 30 50 60 100 60" /><path className="v" d="M0 90 C50 90 50 60 100 60" /></svg>
            <ul className="lp-outcomes">
              <li className="ok">They agree, no open doubts: graded</li>
              <li className="hold">Anything in doubt: “Not judging yet”</li>
              <li className="bad">They disagree: grading paused</li>
            </ul>
          </div>
        </section>

        <section className="lp-status" aria-labelledby="lp-status-h">
          <h2 id="lp-status-h">What's real today</h2>
          <dl>
            <div className="ok"><dt>Works now</dt><dd>Samples, correction, live probes and waveforms, answer checking, all offline in your browser.</dd></div>
            <div className="srv"><dt>Needs the Spectral server</dt><dd>The native ngspice cross-check and photo recognition. Both are passcode-protected whenever the server is reachable beyond your own machine.</dd></div>
            <div className="no"><dt>Not tested live yet</dt><dd>Photo recognition is built and tested against a stand-in, but hasn't read a real photo with the real model yet. This preview's recognition options are labelled mocks.</dd></div>
            <div className="no"><dt>Not measured yet</dt><dd>No accuracy figures. They'll be published only after the 30-photo benchmark runs.</dd></div>
          </dl>
        </section>

        <section className="lp-end" aria-labelledby="lp-end-h">
          <h2 id="lp-end-h">See it on a real circuit.</h2>
          <div className="lp-ctas">
            <a className="lp-btn lp-primary" href="#/workspace">Open Spectral</a>
            <a className="lp-btn lp-ghost" href="#/workspace/sample/rc">Start with the sample circuit</a>
          </div>
        </section>
      </main>

      <footer className="lp-foot">
        <p><b>Spectral</b>, a Kiroween 2026 entry (Frankenstein category). Prototype.</p>
        <p>Built with Kiro (spec-driven design and code for the benchmark harness) and Claude (Anthropic); who wrote what is recorded in docs/kiro-evidence. No trackers, no cookies on this page.</p>
      </footer>
    </div>
  );
}

/** Read-only scope. Dim: the whole run. Bright: the run up to tNow. Every number is a solver sample. */
function MiniScope({ time, vin, vout, tNow, vIn, vOut, outRest }: { time: number[]; vin?: number[]; vout?: number[]; tNow: number; vIn: number | null; vOut: number | null; outRest: number | null }) {
  const W = 600, H = 140, pad = 8;
  const t1 = time[time.length - 1], vmax = 5.5;
  const x = (t: number) => pad + (t / t1) * (W - 2 * pad);
  const y = (v: number) => H - pad - (v / vmax) * (H - 2 * pad);
  const path = (vs?: number[]) => {
    if (!vs) return "";
    const step = Math.max(1, Math.floor(time.length / 500));
    let d = "";
    for (let i = 0; i < time.length; i += step) d += `${d ? "L" : "M"}${x(time[i]).toFixed(1)} ${y(vs[i]).toFixed(1)}`;
    return d;
  };
  const dIn = useMemo(() => path(vin), [vin]); // eslint-disable-line react-hooks/exhaustive-deps
  const dOut = useMemo(() => path(vout), [vout]); // eslint-disable-line react-hooks/exhaustive-deps
  const xc = x(tNow);
  return (
    <div className="lp-scope">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Scope: input steps from 0 to 5 V at 0.5 ms; output charges to ${outRest === null ? "—" : formatSI(outRest, "V")} at 3 ms.`}>
        <defs><clipPath id="lp-upto"><rect x={0} y={0} width={xc} height={H} /></clipPath></defs>
        {Array.from({ length: 13 }, (_, i) => <line key={"v" + i} x1={pad + (i * (W - 2 * pad)) / 12} x2={pad + (i * (W - 2 * pad)) / 12} y1={pad} y2={H - pad} className="g" />)}
        {Array.from({ length: 6 }, (_, i) => <line key={"h" + i} y1={pad + (i * (H - 2 * pad)) / 5} y2={pad + (i * (H - 2 * pad)) / 5} x1={pad} x2={W - pad} className="g" />)}
        <path d={dIn} className="tin dim" /><path d={dOut} className="tout dim" />
        <g clipPath="url(#lp-upto)"><path d={dIn} className="tin" /><path d={dOut} className="tout" /></g>
        <line x1={xc} x2={xc} y1={pad} y2={H - pad} className="cur" />
        {vOut !== null && <circle cx={xc} cy={y(vOut)} r={4.5} className="dotout" />}
      </svg>
      <p className="lp-read"><span className="in">in {vIn === null ? "—" : formatSI(vIn, "V")}</span><span className="out">out {vOut === null ? "—" : formatSI(vOut, "V")}</span><span className="t">at t = {Number((tNow * 1e3).toFixed(2))} ms, computed in your browser</span></p>
    </div>
  );
}
