// Spectral UI prototype — authored by Claude.
// Oscilloscope-style plot: 10×8 graticule, 1-2-5 volts/div and time/div, hover crosshair readout,
// cursor A (drives ghost probes) and optional cursor B for Δt / ΔV measurement, time zoom.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { formatSI } from "../../core/src/index.ts";
import type { Probe } from "./Schematic.tsx";

interface Props {
  time: number[];
  series: Array<{ probe: Probe; values: number[] }>;
  cursor: number; // index into time (cursor A)
  onCursor: (i: number) => void;
}

const DIV_X = 10, DIV_Y = 8;

/** smallest 1-2-5 step >= x */
export function step125(x: number): number {
  if (!(x > 0)) return 1;
  const mag = 10 ** Math.floor(Math.log10(x));
  for (const m of [1, 2, 5, 10]) if (m * mag >= x * (1 - 1e-9)) return m * mag;
  return 10 * mag;
}

function idxAt(time: number[], t: number): number {
  let lo = 0, hi = time.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (time[mid] < t) lo = mid; else hi = mid; }
  return t - time[lo] < time[hi] - t ? lo : hi;
}

export function WaveformPlot({ time, series, cursor, onCursor }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 600, h: 260 });
  const [hover, setHover] = useState<number | null>(null);
  const [cursorB, setCursorB] = useState<number | null>(null);
  const [win, setWin] = useState<[number, number] | null>(null); // time window when zoomed
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { setWin(null); setCursorB(null); }, [time.length, time[time.length - 1]]);

  const tEnd = time[time.length - 1] || 1;
  const [t0, t1] = win ?? [0, tEnd];
  const { w, h } = size;
  const narrow = w < 520;
  const m = { l: 10, r: 10, t: 10, b: 24 };
  const iw = Math.max(10, w - m.l - m.r), ih = Math.max(10, h - m.t - m.b);

  // shared vertical scale: 1-2-5 volts/div, centred on the data
  const { vdiv, vmid } = useMemo(() => {
    let lo = Infinity, hi = -Infinity;
    for (const s of series) for (const v of s.values) { if (v < lo) lo = v; if (v > hi) hi = v; }
    if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
    const vdiv = step125(((hi - lo) || Math.abs(hi) || 1) / (DIV_Y - 1));
    const vmid = Math.round(((hi + lo) / 2) / vdiv) * vdiv;
    return { vdiv, vmid };
  }, [series]);
  const tdiv = (t1 - t0) / DIV_X;

  const X = (t: number) => m.l + ((t - t0) / (t1 - t0)) * iw;
  const Y = (v: number) => m.t + ih / 2 - ((v - vmid) / vdiv) * (ih / DIV_Y);
  const i0 = idxAt(time, t0), i1 = idxAt(time, t1);
  const stride = Math.max(1, Math.floor((i1 - i0) / (iw * 2)));
  const pathOf = (vals: number[]) => {
    let d = "";
    for (let i = i0; i <= i1; i += stride) d += `${i === i0 ? "M" : "L"}${X(time[i]).toFixed(1)} ${Y(vals[i]).toFixed(1)}`;
    return d + `L${X(time[i1]).toFixed(1)} ${Y(vals[i1]).toFixed(1)}`;
  };

  const tAt = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    return Math.min(Math.max(t0 + ((clientX - r.left - m.l) / iw) * (t1 - t0), t0), t1);
  };
  const drag = useRef(false);
  const zoomT = (f: number) => {
    const c = time[cursor];
    const span = Math.min(tEnd, (t1 - t0) / f);
    if (span >= tEnd * 0.999) return setWin(null);
    let a = c - span / 2; a = Math.max(0, Math.min(a, tEnd - span));
    setWin([a, a + span]);
  };

  const ia = Math.min(cursor, time.length - 1);
  const show = hover ?? ia;
  const grat: React.ReactNode[] = [];
  for (let i = 0; i <= DIV_X; i++) grat.push(<line key={"gx" + i} x1={m.l + (i * iw) / DIV_X} x2={m.l + (i * iw) / DIV_X} y1={m.t} y2={m.t + ih} className={i === DIV_X / 2 ? "gmaj" : "gl"} />);
  for (let j = 0; j <= DIV_Y; j++) grat.push(<line key={"gy" + j} y1={m.t + (j * ih) / DIV_Y} y2={m.t + (j * ih) / DIV_Y} x1={m.l} x2={m.l + iw} className={j === DIV_Y / 2 ? "gmaj" : "gl"} />);
  for (let i = 0; i <= DIV_X * 5; i++) grat.push(<line key={"tx" + i} x1={m.l + (i * iw) / (DIV_X * 5)} x2={m.l + (i * iw) / (DIV_X * 5)} y1={m.t + ih / 2 - 3} y2={m.t + ih / 2 + 3} className="gmaj" />);
  for (let j = 0; j <= DIV_Y * 5; j++) grat.push(<line key={"ty" + j} y1={m.t + (j * ih) / (DIV_Y * 5)} y2={m.t + (j * ih) / (DIV_Y * 5)} x1={m.l + iw / 2 - 3} x2={m.l + iw / 2 + 3} className="gmaj" />);

  const readX = Math.min(Math.max(X(time[show]) + 12, m.l), w - 170);

  return (
    <div className="scope">
      <div className="scopebar">
        <span className="knob" title="Volts per division">{formatSI(vdiv, "V")}/div</span>
        <span className="knob" title="Time per division">{formatSI(tdiv, "s", 2)}/div</span>
        <span className="knob dim" title="Screen centre">centre {formatSI(vmid, "V", 2)}</span>
        <span className="sp" />
        <button className="kbtn" onClick={() => zoomT(2)} aria-label="Zoom in on time">+</button>
        <button className="kbtn" onClick={() => zoomT(0.5)} aria-label="Zoom out on time" disabled={!win}>−</button>
        <button className="kbtn wide" onClick={() => setWin(null)} disabled={!win}>Full</button>
        <button className={`kbtn wide${cursorB !== null ? " on" : ""}`} aria-pressed={cursorB !== null}
          onClick={() => setCursorB(cursorB === null ? Math.min(time.length - 1, ia + Math.round((i1 - i0) / 5)) : null)}>
          Measure
        </button>
      </div>
      <div className="wave" ref={box}
        onPointerDown={(e) => {
          drag.current = true; (e.target as Element).setPointerCapture?.(e.pointerId);
          const i = idxAt(time, tAt(e.clientX));
          if (e.shiftKey && cursorB !== null) setCursorB(i); else onCursor(i);
        }}
        onPointerMove={(e) => {
          const i = idxAt(time, tAt(e.clientX));
          if (e.pointerType === "mouse") setHover(i);
          if (drag.current) { if (e.shiftKey && cursorB !== null) setCursorB(i); else onCursor(i); }
        }}
        onPointerUp={() => (drag.current = false)}
        onPointerLeave={() => setHover(null)}
        onDoubleClick={() => zoomT(2)}
        role="slider" tabIndex={0} aria-label="Time cursor A. Arrow keys move it; Shift for larger steps; B moves cursor B here"
        aria-valuemin={0} aria-valuemax={tEnd} aria-valuenow={time[ia]} aria-valuetext={formatSI(time[ia] ?? 0, "s")}
        onKeyDown={(e) => {
          const step = Math.max(1, Math.round((i1 - i0) / (e.shiftKey ? 10 : 100)));
          if (e.key === "ArrowRight") { e.preventDefault(); onCursor(Math.min(time.length - 1, ia + step)); }
          if (e.key === "ArrowLeft") { e.preventDefault(); onCursor(Math.max(0, ia - step)); }
          if (e.key.toLowerCase() === "b") setCursorB(ia);
          if (e.key === "+" || e.key === "=") zoomT(2);
          if (e.key === "-") zoomT(0.5);
        }}>
        <svg width={w} height={h} aria-hidden="true">
          <rect x={m.l} y={m.t} width={iw} height={ih} className="screen" />
          {grat}
          <clipPath id="scr"><rect x={m.l} y={m.t} width={iw} height={ih} /></clipPath>
          <g clipPath="url(#scr)">
            {cursorB !== null && <rect x={Math.min(X(time[ia]), X(time[cursorB]))} y={m.t} width={Math.abs(X(time[cursorB]) - X(time[ia]))} height={ih} className="mspan" />}
            {series.map((s) => <path key={s.probe.node} d={pathOf(s.values)} className="trace" style={{ stroke: s.probe.color }} />)}
            {hover !== null && <line x1={X(time[hover])} x2={X(time[hover])} y1={m.t} y2={m.t + ih} className="hoverline" />}
            <line x1={X(time[ia])} x2={X(time[ia])} y1={m.t} y2={m.t + ih} className="cursor" />
            {cursorB !== null && <line x1={X(time[cursorB])} x2={X(time[cursorB])} y1={m.t} y2={m.t + ih} className="cursor b" />}
            {series.map((s) => <circle key={"c" + s.probe.node} cx={X(time[ia])} cy={Y(s.values[ia])} r={4.5} style={{ fill: s.probe.color }} className="cdot" />)}
          </g>
          <text x={X(time[ia])} y={m.t + ih + 17} textAnchor="middle" className="ctag">A</text>
          {cursorB !== null && <text x={X(time[cursorB])} y={m.t + ih + 17} textAnchor="middle" className="ctag">B</text>}
          <text x={m.l + 4} y={m.t + ih + 17} className="tick">{formatSI(t0, "s", 2)}</text>
          {!narrow && <text x={m.l + iw - 4} y={m.t + ih + 17} textAnchor="end" className="tick">{formatSI(t1, "s", 2)}</text>}
        </svg>
        {series.length > 0 && (
          <div className="readout-float" style={{ left: readX }} aria-hidden="true">
            <b>{hover !== null ? "t" : "A"} = {formatSI(time[show], "s")}</b>
            {series.map((s) => <span key={s.probe.node} style={{ color: s.probe.color }}>{s.probe.node}  {formatSI(s.values[show], "V")}</span>)}
          </div>
        )}
        {series.length === 0 && <p className="waveempty">Tap a wire on the schematic to attach a ghost probe.</p>}
      </div>
      {cursorB !== null && (
        <div className="measure" role="status">
          <span>Δt <b>{formatSI(Math.abs(time[cursorB] - time[ia]), "s")}</b></span>
          <span>1/Δt <b>{time[cursorB] !== time[ia] ? formatSI(1 / Math.abs(time[cursorB] - time[ia]), "Hz") : "—"}</b></span>
          {series.map((s) => (
            <span key={s.probe.node} style={{ color: s.probe.color }}>Δ{s.probe.node} <b>{formatSI(s.values[cursorB] - s.values[ia], "V")}</b></span>
          ))}
          <span className="hint">Shift-drag moves B · key B puts B at A</span>
        </div>
      )}
    </div>
  );
}
