// Bridge regrade regression (authored by Claude, 2026-11-29). Complements Kiro's unit tests in
// core/test/engine-check.test.ts (which cover the key guard in core) by driving the real UI: grade the Wheatstone
// bridge, then change it three ways (typed resistor value, R4 re-read, Undo) and check that the old verdict is gone
// at once and a fresh Check grades the NEW circuit. Offline file only: no server, no vision API, no photos.
// Usage: bun build.mjs && npx tsx e2e-bridge-regrade.mts
import { chromium, devices, type Page } from "playwright";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BALANCED, v3 } from "./demo-bridge.mts";

const here = dirname(fileURLToPath(import.meta.url));
const FILE = pathToFileURL(join(here, "dist/index.html")).href;
const results: boolean[] = []; const errs: string[] = [];
const check = (name: string, ok: unknown, detail = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + String(detail).replace(/\s+/g, " ").slice(0, 170) : ""}`); };
const txt = async (p: Page, sel: string) => (await p.locator(sel).first().innerText()).replace(/\s+/g, " ").trim();

// Independent nodal solve for node a (R1 t-a, R2 a-0, R3 t-b, R4 b-0, R5 a-b, V1 = 10 V).
function nodeA(r2: number, r4: number) {
  const g = (r: number) => 1 / r, r1 = 1e3, r3 = 5e3, r5 = 470, v = 10;
  const a11 = g(r1) + g(r2) + g(r5), a12 = -g(r5), a22 = g(r3) + g(r4) + g(r5);
  return (v * g(r1) * a22 - a12 * v * g(r3)) / (a11 * a22 - a12 * a12);
}
const verdicts = (p: Page) => p.locator(".verdict").count();

async function grade(p: Page, answer: string) {
  await p.locator("#ans").fill(answer); await p.locator(".check button.primary").click();
  await p.waitForFunction(() => !/Cross-checking…/.test(document.querySelector(".check")?.textContent ?? ""), undefined, { timeout: 20_000 });
  await p.waitForTimeout(300);
  return txt(p, ".check");
}

async function run(label: string, ctxOpts: Parameters<typeof chromium.launch>[0] & object, tap: boolean) {
  const ctx = await b.newContext(ctxOpts as never);
  const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(e.message));
  const press = (l: ReturnType<Page["getByRole"]>) => (tap ? l.tap() : l.click());
  await p.goto(FILE + "#/workspace/sample/bridge"); await p.waitForTimeout(800);

  // Confirm the smudged R4 as 10 kΩ: the bridge balances.
  if (!(await p.getByRole("button", { name: /^10 kΩ/ }).isVisible())) await press(p.getByRole("button", { name: /^R4,/ }));
  await press(p.getByRole("button", { name: /^10 kΩ/ })); await p.waitForTimeout(300);
  const balanced = nodeA(2e3, 10e3);
  check(`${label} independent solve agrees with demo-bridge (${v3(balanced)} V)`, Math.abs(balanced - BALANCED.a) < 1e-9);
  let t = await grade(p, balanced.toFixed(2));
  check(`${label} graded: ${balanced.toFixed(2)} V matches the balanced bridge`, /Matches the preview simulation/.test(t) && (await verdicts(p)) === 1, t);

  // Edit 1: type R2 = 1k in the parts list. The old verdict must vanish before any new Check.
  await press(p.getByRole("tab", { name: "Parts list" }));
  const r2 = p.getByLabel(/R2 value in/); await r2.fill("1k"); await r2.press("Enter"); await p.waitForTimeout(300);
  check(`${label} edit R2: old verdict hidden immediately`, (await verdicts(p)) === 0, await txt(p, ".check"));
  t = await grade(p, balanced.toFixed(2));
  check(`${label} edit R2: the old answer is now graded wrong`, !/Matches the preview simulation/.test(t), t);
  const edited = nodeA(1e3, 10e3);
  t = await grade(p, edited.toFixed(2));
  check(`${label} edit R2: the new answer ${edited.toFixed(2)} V matches`, /Matches the preview simulation/.test(t), t);

  // Edit 2: re-read R4 as 1 kΩ (typed in the parts list). Verdict hidden again.
  const r4 = p.getByLabel(/R4 value in/); await r4.fill("1k"); await r4.press("Enter"); await p.waitForTimeout(300);
  check(`${label} edit R4: old verdict hidden immediately`, (await verdicts(p)) === 0, await txt(p, ".check"));
  const both = nodeA(1e3, 1e3);
  t = await grade(p, both.toFixed(2));
  check(`${label} edit R4: new answer ${both.toFixed(2)} V matches`, /Matches the preview simulation/.test(t), t);

  // Edit 3: Undo restores R4 = 10 kΩ. A verdict for the undone circuit must not survive.
  await press(p.getByRole("button", { name: "Undo" })); await p.waitForTimeout(300);
  check(`${label} undo: old verdict hidden immediately`, (await verdicts(p)) === 0, await txt(p, ".check"));
  t = await grade(p, edited.toFixed(2));
  check(`${label} undo: grades the restored circuit (${edited.toFixed(2)} V)`, /Matches the preview simulation/.test(t), t);
  await ctx.close();
}

const b = await chromium.launch();
try {
  await run("[desktop]", { viewport: { width: 1366, height: 900 } } as never, false);
  await run("[Pixel 7 profile]", { ...devices["Pixel 7"] } as never, true);
} finally { await b.close(); }
check("no page errors", errs.length === 0, errs.join("; "));
const passed = results.filter(Boolean).length;
console.log(`\nBridge regrade checks: ${passed}/${results.length} passed`);
process.exit(passed === results.length ? 0 : 1);
