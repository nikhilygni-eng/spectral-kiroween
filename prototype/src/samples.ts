// Spectral UI prototype — authored by Claude. SAMPLE DATA.
// The "recognition" results below are hand-written mock outputs, not model predictions.
// The simulation that runs on them is real (core/src/solver.ts).

import type { Analysis, Component } from "../../core/src/index.ts";

export type Pt = [number, number];

export interface Recog {
  /** mock recognizer confidence 0..1 */
  confidence: number;
  /** what the mock recognizer read from the sketch */
  readAs: string;
  /** alternatives offered as one-tap fixes */
  alternatives?: Array<{ label: string; patch: Partial<Component> }>;
}

export interface PlacedComponent extends Component {
  at: [Pt, Pt];
  label: string;
  recog: Recog;
  confirmed?: boolean;
}

export interface Question {
  prompt: string;
  unit: string;
  /** how to read the simulated answer */
  measure: { kind: "op-voltage"; node: string } | { kind: "tran-voltage-at"; node: string; t: number };
}

export interface Sample {
  key: string;
  title: string;
  course: string;
  analysis: Analysis;
  wires: Record<string, Array<[Pt, Pt]>>;
  dots: Pt[];
  ground: Pt;
  components: PlacedComponent[];
  question: Question;
  view: [number, number, number, number];
  /** optional ghost-tag placement per node: [anchor on wire, tag centre] */
  tags?: Record<string, [Pt, Pt]>;
  /** optional short walkthrough shown above the canvas, so a first-time visitor needs no runbook */
  tryThis?: string[];
}

const ok = (readAs: string, confidence = 0.97): Recog => ({ confidence, readAs });

export const SAMPLES: Sample[] = [
  {
    key: "rc",
    title: "RC low-pass with load",
    course: "Homework 3, problem 2",
    analysis: { type: "tran", step: 5e-6, stop: 6e-3 },
    view: [1, 1, 34, 14],
    wires: {
      in: [[[4, 4], [8, 4]]],
      out: [[[16, 4], [28, 4]]],
      "0": [[[4, 12], [28, 12]]],
    },
    dots: [[20, 4], [20, 12]],
    ground: [16, 12],
    components: [
      {
        id: "V1", kind: "V", nodes: ["in", "0"], at: [[4, 4], [4, 12]], label: "V1",
        wave: { type: "pulse", v1: 0, v2: 5, td: 0.5e-3, tr: 1e-6, tf: 1e-6, pw: 3e-3, per: 0 },
        recog: ok("square wave 0→5 V"),
      },
      { id: "R1", kind: "R", nodes: ["in", "out"], value: 1e3, at: [[8, 4], [16, 4]], label: "R1", recog: ok("1kΩ", 0.95) },
      {
        id: "C1", kind: "C", nodes: ["out", "0"], value: 1e-6, at: [[20, 4], [20, 12]], label: "C1",
        recog: {
          confidence: 0.61, readAs: "capacitor? 1µ",
          alternatives: [
            { label: "Capacitor 1 µF", patch: { kind: "C", value: 1e-6 } },
            { label: "Resistor 1 kΩ", patch: { kind: "R", value: 1e3 } },
          ],
        },
      },
      {
        id: "R2", kind: "R", nodes: ["out", "0"], value: 4.7, at: [[28, 4], [28, 12]], label: "R2",
        recog: {
          confidence: 0.52, readAs: "4.7 (unit unclear)",
          alternatives: [
            { label: "4.7 kΩ", patch: { value: 4.7e3 } },
            { label: "47 kΩ", patch: { value: 47e3 } },
            { label: "4.7 Ω", patch: { value: 4.7 } },
          ],
        },
      },
    ],
    question: { prompt: "Voltage across R2 at t = 3 ms", unit: "V", measure: { kind: "tran-voltage-at", node: "out", t: 3e-3 } },
  },
  {
    key: "bridge",
    title: "Wheatstone bridge",
    course: "Lab 5, pre-lab",
    analysis: { type: "op" },
    view: [-1, 0, 27, 18],
    // pills stack in the empty middle of the bridge, clear of the R2/R4 labels at any zoom
    tags: { a: [[9, 9], [15.4, 11.6]], b: [[19, 9], [15.4, 13.7]], t: [[14, 3], [14, 1.4]] },
    wires: {
      t: [[[2, 3], [20, 3]]],
      a: [[[8, 9], [10, 9]]],
      b: [[[18, 9], [20, 9]]],
      "0": [[[2, 15], [20, 15]]],
    },
    dots: [[8, 3], [8, 9], [20, 9], [8, 15]],
    ground: [11, 15],
    components: [
      { id: "V1", kind: "V", nodes: ["t", "0"], wave: { type: "dc", value: 10 }, at: [[2, 3], [2, 15]], label: "V1", recog: ok("10 V") },
      { id: "R1", kind: "R", nodes: ["t", "a"], value: 1e3, at: [[8, 3], [8, 9]], label: "R1", recog: ok("1k") },
      { id: "R2", kind: "R", nodes: ["a", "0"], value: 2e3, at: [[8, 9], [8, 15]], label: "R2", recog: ok("2k") },
      { id: "R3", kind: "R", nodes: ["t", "b"], value: 5e3, at: [[20, 3], [20, 9]], label: "R3", recog: ok("5k", 0.9) },
      {
        id: "R4", kind: "R", nodes: ["b", "0"], value: 1e3, at: [[20, 9], [20, 15]], label: "R4",
        recog: {
          confidence: 0.58, readAs: "1k or 10k (smudged)",
          alternatives: [
            { label: "10 kΩ", patch: { value: 10e3 } },
            { label: "1 kΩ", patch: { value: 1e3 } },
          ],
        },
      },
      { id: "R5", kind: "R", nodes: ["a", "b"], value: 470, at: [[10, 9], [18, 9]], label: "R5", recog: ok("470", 0.93) },
    ],
    question: { prompt: "Voltage at node a", unit: "V", measure: { kind: "op-voltage", node: "a" } },
    tryThis: [
      "R4's value is smudged. Tap R4 and pick 1 kΩ or 10 kΩ; each choice shows the answer it gives.",
      "Open the Parts list below and change R2 to 1k.",
      "Type node a's voltage under Check an answer, then press Check.",
    ],
  },
];

export const LOW_CONFIDENCE = 0.8;
