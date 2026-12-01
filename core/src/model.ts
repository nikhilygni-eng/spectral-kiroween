// Spectral core prototype — authored by Claude (Anthropic), not by Kiro.
//
// A deliberately small circuit model for the UI prototype and for tests.
// It is NOT the Task 3 circuit model on the laptop (unverified, not seen).
// See docs/INTEGRATION.md for how to map between the two.

export const GROUND = "0";

export type Kind = "R" | "C" | "L" | "V" | "I";

export type Waveform =
  | { type: "dc"; value: number }
  | { type: "pulse"; v1: number; v2: number; td: number; tr: number; tf: number; pw: number; per: number }
  | { type: "sin"; vo: number; va: number; freq: number; td: number };

export interface Component {
  /** Unique id. Netlist name is derived as <Kind><id-suffix>, e.g. R1. */
  id: string;
  kind: Kind;
  /** [positive/first node, negative/second node]. Current is measured a → b through the part. */
  nodes: [string, string];
  /** Ohms, farads, henries. Ignored for sources (use `wave`). */
  value?: number;
  /** Source waveform for V and I. */
  wave?: Waveform;
}

export interface Circuit {
  title: string;
  components: Component[];
}

export type Analysis =
  | { type: "op" }
  | { type: "tran"; step: number; stop: number };

/** Source value at time t (SPICE semantics for PULSE and SIN). */
export function sourceValue(w: Waveform, t: number): number {
  switch (w.type) {
    case "dc":
      return w.value;
    case "sin": {
      if (t < w.td) return w.vo;
      return w.vo + w.va * Math.sin(2 * Math.PI * w.freq * (t - w.td));
    }
    case "pulse": {
      const { v1, v2, td, tr, tf, pw, per } = w;
      // SPICE: the pulse sits at v1 up to and including t = td
      if (t <= td) return v1;
      let tt = t - td;
      if (per > 0) tt = tt % per;
      if (tr > 0 && tt < tr) return v1 + ((v2 - v1) * tt) / tr;
      if (tt < tr + pw) return v2;
      if (tf > 0 && tt < tr + pw + tf) return v2 + ((v1 - v2) * (tt - tr - pw)) / tf;
      return v1;
    }
  }
}

export function nodesOf(c: Circuit): string[] {
  const s = new Set<string>();
  for (const comp of c.components) for (const n of comp.nodes) s.add(n);
  return [...s].sort(nodeOrder);
}

/** Ground first, then natural sort ("n2" before "n10"). */
export function nodeOrder(a: string, b: string): number {
  if (a === b) return 0;
  if (a === GROUND) return -1;
  if (b === GROUND) return 1;
  return a.localeCompare(b, "en", { numeric: true });
}
