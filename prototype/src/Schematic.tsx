// Spectral UI prototype — authored by Claude.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatSI, formatSpice, type Waveform } from "../../core/src/index.ts";
import { LOW_CONFIDENCE, type PlacedComponent, type Pt, type Sample } from "./samples.ts";

export const U = 20; // px per grid unit

export interface Probe { node: string; color: string }

interface Props {
  sample: Sample;
  comps: PlacedComponent[];
  layer: "sketch" | "schematic" | "both";
  selected: string | null;
  problemIds: Set<string>;
  problemNodes: Set<string>;
  probes: Probe[];
  probeValue: (node: string) => number | null;
  currentOf: (id: string) => number | null;
  onSelect: (id: string | null) => void;
  onProbe: (node: string) => void;
  photo: string | null;
  bornKey: number;
  /** V4 live mode: detections drawn on the user's own photo instead of the sample layout */
  detections?: { w: number; h: number; boxes: Record<string, [number, number, number, number]>; flagged: Set<string> } | null;
  /** V6: how far probe values can be trusted: cross-checked by ngspice, disputed, or preview only */
  trust?: "verified" | "disputed" | null;
  /** V7 landing only: pulses travel along the drawn wires while a simulation plays back */
  signal?: boolean;
}

const P = (p: Pt) => [p[0] * U, p[1] * U] as const;

export function valueText(c: PlacedComponent): string {
  if (c.kind === "R") return formatSI(c.value ?? NaN, "Ω", 3).replace(".00 ", " ").replace(/\.0 /, " ");
  if (c.kind === "C") return formatSI(c.value ?? NaN, "F", 3).replace(".00 ", " ");
  if (c.kind === "L") return formatSI(c.value ?? NaN, "H", 3).replace(".00 ", " ");
  return waveLabel(c.wave);
}

export function waveLabel(w?: Waveform): string {
  if (!w) return "?";
  if (w.type === "dc") return `${formatSpice(w.value)} V`;
  if (w.type === "pulse") return `${formatSpice(w.v1)}→${formatSpice(w.v2)} V pulse`;
  return `${formatSpice(w.va)} V ${formatSpice(w.freq)}Hz`;
}

/** symbol body in local coordinates: from x=0 to x=len along +x, centred on y=0 */
function body(kind: PlacedComponent["kind"], len: number, wave?: Waveform): { leads: string; sym: string; extra?: React.ReactNode } {
  const c = len / 2;
  const half = kind === "V" || kind === "I" ? 1 : kind === "C" ? 0.22 : 1.2;
  const leads = `M0 0H${(c - half) * U}M${(c + half) * U} 0H${len * U}`;
  const x0 = (c - half) * U;
  switch (kind) {
    case "R": {
      const n = 6, w = (2 * half * U) / n, a = 0.42 * U;
      let d = `M${x0} 0`;
      for (let i = 0; i < n; i++) d += `L${x0 + w * (i + 0.5)} ${i % 2 ? a : -a}`;
      return { leads, sym: d + `L${x0 + 2 * half * U} 0` };
    }
    case "C": {
      const h = 0.8 * U;
      return { leads, sym: `M${x0} ${-h}V${h}M${x0 + 2 * half * U} ${-h}V${h}` };
    }
    case "L": {
      const n = 4, r = (2 * half * U) / n / 2;
      let d = `M${x0} 0`;
      for (let i = 0; i < n; i++) d += `a${r} ${r} 0 0 1 ${2 * r} 0`;
      return { leads, sym: d };
    }
    case "V":
    case "I": {
      const R = U;
      const cx = c * U;
      let inner = "";
      if (kind === "I") inner = `M${cx - 0.55 * U} 0H${cx + 0.5 * U}M${cx + 0.2 * U} ${-0.3 * U}L${cx + 0.55 * U} 0L${cx + 0.2 * U} ${0.3 * U}`;
      else if (wave?.type === "pulse") inner = `M${cx - 0.55 * U} ${0.3 * U}H${cx - 0.25 * U}V${-0.3 * U}H${cx + 0.25 * U}V${0.3 * U}H${cx + 0.55 * U}`;
      else if (wave?.type === "sin") inner = `M${cx - 0.55 * U} 0q${0.27 * U} ${-0.7 * U} ${0.55 * U} 0t${0.55 * U} 0`;
      const sign = kind === "V" && wave?.type === "dc"
        ? `M${cx - 0.62 * U} ${-0.18 * U}v${0.36 * U}M${cx - 0.8 * U} 0h${0.36 * U}M${cx + 0.45 * U} 0h${0.36 * U}`
        : "";
      return { leads, sym: `M${cx - R} 0a${R} ${R} 0 1 0 ${2 * R} 0a${R} ${R} 0 1 0 ${-2 * R} 0` + inner + sign };
    }
  }
}

function Part({ c, selected, flagged, problem, onSelect, current, k, minHit }: {
  c: PlacedComponent; selected: boolean; flagged: boolean; problem: boolean; onSelect: () => void; current: number | null; k: number;
  /** minimum hit size in user units, so the tap target is >= ~46 screen px at any zoom */
  minHit: number;
}) {
  const [a, b] = c.at;
  const [ax, ay] = P(a);
  const [bx, by] = P(b);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ang = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
  const { leads, sym } = body(c.kind, len, c.wave);
  const vertical = Math.abs(Math.abs(ang) - 90) < 1;
  const mx = (ax + bx) / 2, my = (ay + by) / 2;
  const line = 16 * k;
  const lx = vertical ? mx + 1.35 * U : mx, ly = vertical ? my - line * 0.35 : my - 1.1 * U - line;
  const anchor = vertical ? "start" : "middle";
  const cls = ["part", selected && "sel", flagged && "flag", problem && "bad"].filter(Boolean).join(" ");
  return (
    <g className={cls} data-part={c.id}>
      <g transform={`translate(${ax} ${ay}) rotate(${ang})`}>
        {(flagged || problem) && <rect className="halo" x={(len / 2 - 1.6) * U} y={-1.3 * U} width={3.2 * U} height={2.6 * U} rx={6} />}
        <path className="ink draw" d={leads} pathLength={1} />
        <path className="ink sym draw" d={sym} pathLength={1} />
        <rect
          className="hit" x={(len / 2) * U - Math.max(3.4 * U, minHit) / 2} y={-Math.max(2.8 * U, minHit) / 2} width={Math.max(3.4 * U, minHit)} height={Math.max(2.8 * U, minHit)}
          role="button" tabIndex={0} aria-label={`${c.label}, ${valueText(c)}${flagged ? ", needs confirmation" : ""}`}
          onClick={(e) => { e.stopPropagation(); onSelect(); }}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(); } }}
        />
      </g>
      <g style={{ fontSize: 14 * k }}>
        <text className="plabel" x={lx} y={ly} textAnchor={anchor} style={{ fontSize: 14 * k }}>{c.label}</text>
        <text className="pval" x={lx} y={ly + line} textAnchor={anchor} style={{ fontSize: 13 * k }}>{valueText(c)}{flagged ? " ?" : ""}</text>
        {selected && current !== null && (
          <text className="pcur" x={lx} y={ly + 2 * line} textAnchor={anchor} style={{ fontSize: 13 * k }}>{formatSI(current, "A")}</text>
        )}
      </g>
    </g>
  );
}

function Ground({ at }: { at: Pt }) {
  const [x, y] = P(at);
  return (
    <path className="ink draw" pathLength={1}
      d={`M${x} ${y}v${0.6 * U}M${x - 0.7 * U} ${y + 0.6 * U}h${1.4 * U}M${x - 0.45 * U} ${y + 0.9 * U}h${0.9 * U}M${x - 0.2 * U} ${y + 1.2 * U}h${0.4 * U}`} />
  );
}

type View = { x: number; y: number; w: number; h: number };
const MIN_ZOOM = 1, MAX_ZOOM = 5;

export interface SchematicHandle { zoomBy: (f: number) => void; fit: () => void; focusPart: (id: string) => void }

export const Schematic = React.forwardRef<SchematicHandle, Props>(function Schematic(p, ref) {
  const { sample } = p;
  const home: View = useMemo(() => { const [x, y, w, h] = sample.view; return { x: x * U, y: y * U, w: w * U, h: h * U }; }, [sample]);
  const [view, setView] = useState<View>(home);
  const [px, setPx] = useState({ w: 800, h: 400 });
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => setView(home), [home]);
  useEffect(() => {
    const el = svg.current!;
    const ro = new ResizeObserver(() => setPx({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // with preserveAspectRatio="meet", the effective scale is the smaller axis ratio
  const ppu = Math.min(px.w / view.w, px.h / view.h); // screen px per user unit
  const zoom = home.w / view.w;
  // keep labels >= 12.5 px on screen, but never smaller than design size, never huge
  const k = ppu > 0 && Number.isFinite(ppu) ? Math.min(1.9, Math.max(1, 12.5 / 13 / ppu)) : 1;

  const clampView = (v: View): View => {
    const z = home.w / v.w;
    if (z < MIN_ZOOM) return home;
    if (z > MAX_ZOOM) { const f = (home.w / MAX_ZOOM) / v.w; v = { x: v.x + (v.w - v.w * f) / 2, y: v.y + (v.h - v.h * f) / 2, w: v.w * f, h: v.h * f }; }
    const mx = home.x - v.w * 0.25, Mx = home.x + home.w - v.w * 0.75;
    const my = home.y - v.h * 0.25, My = home.y + home.h - v.h * 0.75;
    return { ...v, x: Math.min(Math.max(v.x, mx), Mx), y: Math.min(Math.max(v.y, my), My) };
  };
  /** zoom by f around a point given in user units */
  const zoomAt = useCallback((f: number, ux: number, uy: number) => {
    setView((v) => clampView({ x: ux - (ux - v.x) / f, y: uy - (uy - v.y) / f, w: v.w / f, h: v.h / f }));
  }, [home]);
  const toUser = (clientX: number, clientY: number) => {
    const r = svg.current!.getBoundingClientRect();
    const s = Math.min(r.width / view.w, r.height / view.h);
    const ox = (r.width - view.w * s) / 2, oy = (r.height - view.h * s) / 2;
    return [view.x + (clientX - r.left - ox) / s, view.y + (clientY - r.top - oy) / s] as const;
  };

  React.useImperativeHandle(ref, () => ({
    zoomBy: (f) => zoomAt(f, view.x + view.w / 2, view.y + view.h / 2),
    fit: () => setView(home),
    focusPart: (id) => {
      const c = p.comps.find((x) => x.id === id);
      if (!c) return;
      const cx = ((c.at[0][0] + c.at[1][0]) / 2) * U, cy = ((c.at[0][1] + c.at[1][1]) / 2) * U;
      const w = home.w / 2, h = home.h / 2;
      setView(clampView({ x: cx - w / 2, y: cy - h / 2, w, h }));
    },
  }), [view, home, p.comps, zoomAt]);

  // wheel zoom (needs a non-passive listener)
  useEffect(() => {
    const el = svg.current!;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaY) < 1) return;
      e.preventDefault();
      const [ux, uy] = toUser(e.clientX, e.clientY);
      zoomAt(Math.exp(-Math.max(-200, Math.min(200, e.deltaY)) * 0.002), ux, uy);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  // pointer pan + pinch
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: boolean; startDist?: number; startView?: View; mid?: readonly [number, number] }>({ moved: false });
  const onPointerDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) gesture.current = { moved: false };
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = { moved: true, startDist: Math.hypot(a.x - b.x, a.y - b.y), startView: view, mid: toUser((a.x + b.x) / 2, (a.y + b.y) / 2) };
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const now = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, now);
    const g = gesture.current;
    if (pointers.current.size === 2 && g.startDist && g.startView && g.mid) {
      const [a, b] = [...pointers.current.values()];
      const f = Math.hypot(a.x - b.x, a.y - b.y) / g.startDist;
      const sv = g.startView, [ux, uy] = g.mid;
      setView(clampView({ x: ux - (ux - sv.x) / f, y: uy - (uy - sv.y) / f, w: sv.w / f, h: sv.h / f }));
      return;
    }
    if (pointers.current.size === 1) {
      const dx = now.x - prev.x, dy = now.y - prev.y;
      if (!g.moved && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 0.5) return;
      if (!g.moved) { g.moved = Math.abs(dx) + Math.abs(dy) > 3; if (!g.moved) return; svg.current!.setPointerCapture(e.pointerId); }
      if (zoom <= 1.001) return; // nothing to pan at fit
      const r = svg.current!.getBoundingClientRect();
      const s = Math.min(r.width / view.w, r.height / view.h);
      setView((v) => clampView({ ...v, x: v.x - dx / s, y: v.y - dy / s }));
    }
  };
  const onPointerUp = (e: React.PointerEvent) => { pointers.current.delete(e.pointerId); };

  // V6: hovering or focusing a wire previews its ghost probe before it is pinned
  const [peek, setPeek] = useState<string | null>(null);
  useEffect(() => setPeek(null), [p.bornKey]);
  const nodeLabel = (node: string) => (node === "0" ? "ground" : node);
  const vText = (node: string) => { const v = p.probeValue(node); return v === null ? "no value" : formatSI(v, "V"); };
  const trustMark = p.trust === "verified" ? " ✓" : p.trust === "disputed" ? " ?" : "";

  const tagAt = (node: string): [number, number] => {
    const seg = sample.wires[node]?.[0];
    if (!seg) return [0, 0];
    const [[x1, y1], [x2, y2]] = seg;
    return [((x1 + x2) / 2) * U, ((y1 + y2) / 2) * U];
  };

  return (
    <svg ref={svg} className="schem" viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} preserveAspectRatio="xMidYMid meet"
      onClick={() => p.onSelect(null)} role="group" aria-label={`Schematic: ${sample.title}. Zoom ${zoom.toFixed(1)}×`}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
      onClickCapture={(e) => { if (gesture.current.moved) { e.stopPropagation(); gesture.current.moved = false; } }}
      data-zoom={zoom.toFixed(2)}>
      <defs>
        <filter id="pencil" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="7" />
          <feDisplacementMap in="SourceGraphic" scale="7" />
        </filter>
        <pattern id="grid" width={U} height={U} patternUnits="userSpaceOnUse">
          <path d={`M${U} 0H0V${U}`} fill="none" className="gridline" />
        </pattern>
        <pattern id="grid5" width={U * 5} height={U * 5} patternUnits="userSpaceOnUse">
          <path d={`M${U * 5} 0H0V${U * 5}`} fill="none" className="gridline5" />
        </pattern>
      </defs>
      <rect x={home.x - home.w} y={home.y - home.h} width={home.w * 3} height={home.h * 3} fill="url(#grid)" />
      <rect x={home.x - home.w} y={home.y - home.h} width={home.w * 3} height={home.h * 3} fill="url(#grid5)" />
      {p.detections && (() => {
        const d = p.detections;
        const s = Math.min(home.w / d.w, home.h / d.h), ox = home.x + (home.w - d.w * s) / 2, oy = home.y + (home.h - d.h * s) / 2;
        return (
          <g className="livephoto">
            {p.photo && <image href={p.photo} x={ox} y={oy} width={d.w * s} height={d.h * s} preserveAspectRatio="none" />}
            {p.comps.map((c) => {
              const b = d.boxes[c.id];
              if (!b) return null;
              const fl = d.flagged.has(c.id), sel = p.selected === c.id;
              const x = ox + b[0] * s, y = oy + b[1] * s, w = Math.max(b[2] * s, 6), h = Math.max(b[3] * s, 6);
              return (
                <g key={c.id} className={`det${fl ? " flag" : ""}${sel ? " sel" : ""}`}>
                  <rect x={x} y={y} width={w} height={h} rx={3} role="button" tabIndex={0}
                    aria-label={`${c.label}, ${valueText(c)}${fl ? ", needs confirmation" : ""}`}
                    onClick={(e) => { e.stopPropagation(); p.onSelect(c.id); }}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); p.onSelect(c.id); } }} />
                  <text x={x} y={y - 6 * k} style={{ fontSize: 13 * k }}>{c.label} {valueText(c)}{fl ? " ?" : ""}</text>
                </g>
              );
            })}
          </g>
        );
      })()}
      {!p.detections && p.photo && (p.layer !== "schematic") && (
        <image href={p.photo} x={home.x} y={home.y} width={home.w} height={home.h} preserveAspectRatio="xMidYMid meet" opacity={0.55} />
      )}

      {!p.detections && p.layer !== "schematic" && !p.photo && (
        <g className="sketch" filter="url(#pencil)" aria-hidden="true">
          {Object.values(sample.wires).flat().map(([a, b], i) => <line key={i} x1={a[0] * U} y1={a[1] * U} x2={b[0] * U + 3} y2={b[1] * U - 2} />)}
          {sample.components.map((c) => {
            const [a, b] = c.at;
            const [ax, ay] = P(a);
            const [bx, by] = P(b);
            const ang = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
            const { leads, sym } = body(c.kind, Math.hypot(b[0] - a[0], b[1] - a[1]), c.wave);
            const vertical = Math.abs(ax - bx) < 1;
            const mx = (ax + bx) / 2, my = (ay + by) / 2;
            return (
              <g key={c.id}>
                <g transform={`translate(${ax + 2} ${ay + 1}) rotate(${ang + 1.2})`}><path d={leads + sym} /></g>
                {p.layer === "sketch" && (
                  <text className="hand" style={{ fontSize: 24 * k }} x={vertical ? mx + 1.4 * U : mx} y={vertical ? my + 6 : my - 1.3 * U}
                    textAnchor={vertical ? "start" : "middle"}>{c.recog.readAs}</text>
                )}
              </g>
            );
          })}
          <Ground at={sample.ground} />
        </g>
      )}

      {!p.detections && p.layer !== "sketch" && (
        <g className="alive" key={p.bornKey}>
          {Object.entries(sample.wires).map(([node, segs]) =>
            segs.map(([a, b], i) => (
              <line key={node + i} className={`ink wire draw${p.problemNodes.has(node) ? " badwire" : ""}${p.probes.some((q) => q.node === node) ? " probed" : ""}`} pathLength={1}
                x1={a[0] * U} y1={a[1] * U} x2={b[0] * U} y2={b[1] * U} />
            )),
          )}
          {p.signal && Object.entries(sample.wires).map(([node, segs]) =>
            segs.map(([a, b], i) => (
              <line key={"s" + node + i} className={`signal sig-${node === "0" ? "gnd" : node}`} pathLength={1} aria-hidden="true"
                style={{ animationDelay: `${(i * 0.17) % 0.6}s` }}
                x1={a[0] * U} y1={a[1] * U} x2={b[0] * U} y2={b[1] * U} />
            )),
          )}
          {sample.dots.map(([x, y], i) => <circle key={i} className="dot" cx={x * U} cy={y * U} r={3.5} />)}
          <Ground at={sample.ground} />
          {p.comps.map((c) => (
            <Part key={c.id} c={c} selected={p.selected === c.id} k={k} minHit={ppu > 0 && Number.isFinite(ppu) ? 46 / ppu : 0}
              flagged={!c.confirmed && c.recog.confidence < LOW_CONFIDENCE}
              problem={p.problemIds.has(c.id)}
              current={p.currentOf(c.id)}
              onSelect={() => p.onSelect(c.id)} />
          ))}
          {Object.entries(sample.wires).map(([node, segs]) =>
            segs.map(([a, b], i) => (
              <line key={"h" + node + i} className="wirehit" x1={a[0] * U} y1={a[1] * U} x2={b[0] * U} y2={b[1] * U}
                style={{ strokeWidth: 22 * k }}
                role="button" tabIndex={0}
                aria-label={`${p.probes.some((q) => q.node === node) ? "Remove probe from" : "Probe"} node ${nodeLabel(node)}, ${vText(node)}${p.trust === "disputed" ? ", engines disagree" : p.trust === "verified" ? ", cross-checked" : ""}`}
                onPointerEnter={(e) => { if (e.pointerType === "mouse") setPeek(node); }} onPointerLeave={() => setPeek((x) => (x === node ? null : x))}
                onFocus={() => setPeek(node)} onBlur={() => setPeek((x) => (x === node ? null : x))}
                onClick={(e) => { e.stopPropagation(); p.onProbe(node); }}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); p.onProbe(node); } }} />
            )),
          )}
        </g>
      )}

      {!p.detections && p.layer !== "sketch" && peek && !p.probes.some((q) => q.node === peek) && (() => {
        const placed = sample.tags?.[peek];
        const [x, y] = placed ? [placed[0][0] * U, placed[0][1] * U] : tagAt(peek);
        const text = `${peek === "0" ? "gnd" : peek}  ${p.probeValue(peek) === null ? "—" : formatSI(p.probeValue(peek)!, "V")}`;
        const w = (text.length * 7.8 + 20) * k, h = 22 * k, ty = y - 34 * k;
        return (
          <g className="ghost peek" aria-hidden="true" pointerEvents="none">
            <circle cx={x} cy={y} r={5} className="ghostring" />
            <line x1={x} y1={y} x2={x} y2={ty} className="ghoststem" />
            <rect x={x - w / 2} y={ty - h / 2} width={w} height={h} rx={h / 2} className="ghostpill" />
            <text x={x} y={ty + 4.5 * k} textAnchor="middle" className="ghosttext" style={{ fontSize: 13 * k }}>{text}</text>
            <text x={x} y={ty + h * 1.15} textAnchor="middle" className="peekhint" style={{ fontSize: 10.5 * k }}>tap to pin</text>
          </g>
        );
      })()}
      {!p.detections && p.layer !== "sketch" && p.probes.map((pr, i) => {
        const placed = sample.tags?.[pr.node];
        const [x, y] = placed ? [placed[0][0] * U, placed[0][1] * U] : tagAt(pr.node);
        const [tx0, ty0] = placed ? [placed[1][0] * U, placed[1][1] * U] : [x, y - 34 - (i % 2) * 6];
        // Auto-placed pills keep the same distance from their wire point in screen terms. A sample's
        // hand-placed tag is an absolute spot chosen to sit in empty space, so it is not scaled (scaling it
        // at phone width pushed the bridge's a/b pills onto R2's value and R4's symbol).
        const tx = placed ? tx0 : x + (tx0 - x) * k, ty = placed ? ty0 : y + (ty0 - y) * k;
        const v = p.probeValue(pr.node);
        const text = `${pr.node === "0" ? "gnd" : pr.node}  ${v === null ? "—" : formatSI(v, "V")}${trustMark}`;
        // hand-placed pills sit in a fixed gap, so their growth on small screens is capped to fit it
        const kp = placed ? Math.min(k, 1.45) : k;
        const w = (text.length * 7.8 + 20) * kp, h = 22 * kp;
        return (
          <g key={pr.node} pointerEvents="none" className={`ghost${p.trust === "disputed" ? " disputed" : p.trust === "verified" ? " verified" : ""}`} style={{ color: pr.color }}>
            <circle cx={x} cy={y} r={6} className="ghostpulse" />
            <line x1={x} y1={y} x2={tx} y2={ty} className="ghoststem" />
            <circle cx={x} cy={y} r={6} className="ghostring" />
            <g className="ghostbody" style={{ transformOrigin: `${x}px ${y}px` }}>
              <rect x={tx - w / 2} y={ty - h / 2} width={w} height={h} rx={h / 2} className="ghostpill" />
              <text x={tx} y={ty + 4.5 * kp} textAnchor="middle" className="ghosttext" style={{ fontSize: 13 * kp }}>{text}</text>
            </g>
          </g>
        );
      })}
    </svg>
  );
});
