// Shared by the judge-demo rehearsal (e2e-demo.mts) and recorder (demo-video.mts). Authored by Claude.
import type { Page } from "playwright";

/** Independent nodal analysis of the built-in bridge (t = 10 V; R1 t-a, R2 a-0, R3 t-b, R4 b-0, R5 a-b). */
export function bridge(R1: number, R2: number, R3: number, R4: number, R5: number, V = 10) {
  const g = (r: number) => 1 / r;
  const a11 = g(R1) + g(R2) + g(R5), a12 = -g(R5), a22 = g(R3) + g(R4) + g(R5);
  const r1 = V * g(R1), r2 = V * g(R3), det = a11 * a22 - a12 * a12;
  const a = (r1 * a22 - a12 * r2) / det, b = (a11 * r2 - a12 * r1) / det;
  return { a, b, iR5: (a - b) / R5 };
}
export const v3 = (x: number) => `${x.toPrecision(3)} V`; // the UI shows three significant figures
export const START = bridge(1e3, 2e3, 5e3, 1e3, 470);
export const BALANCED = bridge(1e3, 2e3, 5e3, 10e3, 470);
export const EDITED = bridge(1e3, 1e3, 5e3, 10e3, 470);
export const bars = async (p: Page) => (await p.locator("button.bar").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""))).join(" | ");
export const nodeIs = (s: string, node: string, v: number) => s.includes(`Node ${node}: ${v3(v)}`);
