// Spectral core prototype — authored by Claude (Anthropic), not by Kiro.
//
// Deterministic SPICE netlist emitter. Same circuit (in any component order)
// -> byte-identical netlist. Refuses to emit when validation finds errors, so
// ngspice is never handed a circuit we already know it cannot solve.

import { Analysis, Circuit, Component, Kind, Waveform } from "./model.ts";
import { formatSpice } from "./units.ts";
import { hasErrors, Issue, validate } from "./validate.ts";

export class NetlistError extends Error {
  constructor(message: string, public issues: Issue[] = []) {
    super(message);
    this.name = "NetlistError";
  }
}

export function spiceName(c: Component): string {
  return c.id.toUpperCase().startsWith(c.kind) ? c.id : `${c.kind}${c.id}`;
}

const KIND_ORDER: Record<Kind, number> = { V: 0, I: 1, R: 2, C: 3, L: 4 };

export function toNetlist(circuit: Circuit, analysis: Analysis): string {
  const issues = validate(circuit);
  if (hasErrors(issues)) {
    throw new NetlistError(`Circuit has ${issues.filter((i) => i.severity === "error").length} error(s); not emitting a netlist.`, issues);
  }
  if (analysis.type === "tran") {
    if (!(analysis.step > 0 && analysis.stop > 0 && analysis.step <= analysis.stop) || !Number.isFinite(analysis.stop))
      throw new NetlistError(`Invalid transient analysis: step=${analysis.step}, stop=${analysis.stop}.`);
  }

  const names = new Map<string, string>();
  for (const comp of circuit.components) {
    const n = spiceName(comp).toUpperCase();
    if (names.has(n)) throw new NetlistError(`Components "${names.get(n)}" and "${comp.id}" map to the same SPICE name ${n}.`);
    names.set(n, comp.id);
  }

  const sorted = [...circuit.components].sort(
    (a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || spiceName(a).localeCompare(spiceName(b), "en", { numeric: true }),
  );

  const title = circuit.title.replace(/[\r\n]+/g, " ").trim() || "untitled";
  const lines = [`* ${title}`];
  for (const comp of sorted) lines.push(elementLine(comp));
  lines.push(analysis.type === "op" ? ".op" : `.tran ${formatSpice(analysis.step)} ${formatSpice(analysis.stop)}`);
  lines.push(".end");
  return lines.join("\n") + "\n";
}

function elementLine(c: Component): string {
  const head = `${spiceName(c)} ${c.nodes[0]} ${c.nodes[1]}`;
  if (c.kind === "V" || c.kind === "I") return `${head} ${waveText(c.wave!)}`;
  return `${head} ${formatSpice(c.value!)}`;
}

export function waveText(w: Waveform): string {
  const f = formatSpice;
  switch (w.type) {
    case "dc":
      return `DC ${f(w.value)}`;
    case "pulse":
      return `PULSE(${[w.v1, w.v2, w.td, w.tr, w.tf, w.pw, w.per].map(f).join(" ")})`;
    case "sin":
      return `SIN(${[w.vo, w.va, w.freq, w.td].map(f).join(" ")})`;
  }
}
