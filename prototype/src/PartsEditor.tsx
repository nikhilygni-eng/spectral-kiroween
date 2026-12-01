// Spectral UI prototype — authored by Claude.
// Manual correction interface: the parts list is the source of truth. Every edit here is
// a real change to the circuit that is validated, simulated and graded.
import React, { useEffect, useState } from "react";
import { GROUND, formatSpice, parseValueDetailed, type Component } from "../../core/src/index.ts";
import type { PlacedComponent } from "./samples.ts";

const KINDS: Array<[Component["kind"], string]> = [["R", "Resistor"], ["C", "Capacitor"], ["L", "Inductor"], ["V", "Voltage source"], ["I", "Current source"]];
const DEFAULTS: Record<Component["kind"], Partial<Component>> = {
  R: { value: 1e3, wave: undefined }, C: { value: 1e-6, wave: undefined }, L: { value: 1e-3, wave: undefined },
  V: { value: undefined, wave: { type: "dc", value: 5 } }, I: { value: undefined, wave: { type: "dc", value: 1e-3 } },
};
const NEW = "__new__";

function level(c: Component): number | undefined {
  if (c.kind === "V" || c.kind === "I") {
    const w = c.wave;
    return !w ? undefined : w.type === "dc" ? w.value : w.type === "pulse" ? w.v2 : w.va;
  }
  return c.value;
}
function withLevel(c: PlacedComponent, v: number): PlacedComponent {
  if (c.kind !== "V" && c.kind !== "I") return { ...c, value: v };
  const w = c.wave ?? { type: "dc", value: v };
  return { ...c, wave: w.type === "dc" ? { ...w, value: v } : w.type === "pulse" ? { ...w, v2: v } : { ...w, va: v } };
}
function unitOf(k: Component["kind"]): string { return ({ R: "Ω", C: "F", L: "H", V: "V", I: "A" } as const)[k]; }

export function PartsEditor({ comps, nodes, onChange }: { comps: PlacedComponent[]; nodes: string[]; onChange: (next: PlacedComponent[]) => void }) {
  const freshNode = () => { let i = 1; while (nodes.includes(`n${i}`)) i++; return `n${i}`; };
  const update = (id: string, f: (c: PlacedComponent) => PlacedComponent) => onChange(comps.map((c) => (c.id === id ? { ...f(c), confirmed: true } : c)));
  const setNode = (id: string, end: 0 | 1, v: string) => update(id, (c) => { const n = [...c.nodes] as [string, string]; n[end] = v === NEW ? freshNode() : v; return { ...c, nodes: n }; });
  const add = () => {
    let i = 1; while (comps.some((c) => c.id === `R${i}`)) i++;
    const id = `R${i}`;
    onChange([...comps, { id, label: id, kind: "R", nodes: [nodes.find((n) => n !== GROUND) ?? "n1", GROUND], value: 1e3, at: [[0, 0], [0, 0]], recog: { confidence: 1, readAs: "added by hand" }, confirmed: true }]);
  };
  const ground = nodes.includes(GROUND) ? GROUND : "";
  const setGround = (n: string) => {
    if (!n || n === GROUND) return;
    const old = nodes.includes(GROUND) ? (() => { let i = 1; while (nodes.includes(`was_gnd${i}`)) i++; return `was_gnd${i}`; })() : null;
    onChange(comps.map((c) => ({ ...c, confirmed: true, nodes: c.nodes.map((x) => (x === n ? GROUND : x === GROUND && old ? old : x)) as [string, string] })));
  };

  return (
    <div className="parts">
      <div className="partsbar">
        <label className="gndpick">Ground node
          <select id="ground" value={ground} onChange={(e) => setGround(e.target.value)}>
            {!ground && <option value="">none — choose one</option>}
            {nodes.map((n) => <option key={n} value={n}>{n === GROUND ? "0 (ground)" : n}</option>)}
          </select>
        </label>
        <button className="ghostbtn" onClick={add}>Add part</button>
        <span className="muted small">Values use SPICE notation: 4.7k, 10u, 1meg. Every change re-simulates.</span>
      </div>
      <div className="scroll">
        <table className="vt edit">
          <thead><tr><th>Part</th><th>Type</th><th>Value</th><th>From</th><th>To</th><th><span className="sr">Remove</span></th></tr></thead>
          <tbody>
            {comps.map((c) => (
              <tr key={c.id} className={c.recog.readAs === "added by hand" ? "added" : ""}>
                <td className="mono">{c.label}</td>
                <td>
                  <select aria-label={`${c.label} type`} value={c.kind} onChange={(e) => { const k = e.target.value as Component["kind"]; update(c.id, (x) => ({ ...x, kind: k, ...DEFAULTS[k] })); }}>
                    {KINDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
                  </select>
                </td>
                <td><ValueCell c={c} onCommit={(v) => update(c.id, (x) => withLevel(x, v))} /></td>
                {[0, 1].map((end) => (
                  <td key={end}>
                    <select aria-label={`${c.label} ${end ? "second" : "first"} terminal${(c.kind === "V" || c.kind === "I") ? (end ? " (−)" : " (+)") : ""}`} value={c.nodes[end]} onChange={(e) => setNode(c.id, end as 0 | 1, e.target.value)}>
                      {nodes.map((n) => <option key={n} value={n}>{n === GROUND ? "0 (gnd)" : n}</option>)}
                      <option value={NEW}>+ new node</option>
                    </select>
                  </td>
                ))}
                <td><button className="ghostbtn sm" aria-label={`Remove ${c.label}`} onClick={() => onChange(comps.filter((x) => x.id !== c.id))}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ValueCell({ c, onCommit }: { c: PlacedComponent; onCommit: (v: number) => void }) {
  const cur = level(c);
  const [text, setText] = useState(cur === undefined ? "" : formatSpice(cur));
  useEffect(() => setText(cur === undefined ? "" : formatSpice(cur)), [cur, c.kind]);
  const p = parseValueDetailed(text.replace(/(Ω|ohms?|F|H|V|A)$/i, ""));
  const passive = c.kind === "R" || c.kind === "C" || c.kind === "L";
  const valid = !!p && (!passive || p.value > 0);
  const commit = () => { if (valid && p!.value !== cur) onCommit(p!.value); };
  return (
    <span className="valcell">
      <input aria-label={`${c.label} value in ${unitOf(c.kind)}`} value={text} onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()} aria-invalid={!valid} spellCheck={false} inputMode="text" />
      <span className="u">{unitOf(c.kind)}</span>
      {!valid && <span className="err small" role="alert">{passive && p && p.value <= 0 ? "must be > 0" : "not a SPICE number"}</span>}
      {valid && p!.ambiguousMega && <span className="warn small">M = milli; mega is “meg”</span>}
    </span>
  );
}
