// First-time judge checks (authored by Claude). Opens the offline single file the way a judge would,
// from the landing page with no runbook, and walks the Wheatstone flow with the keyboard only and at
// phone widths. Complements e2e-demo.mts (which checks every number); this file checks findability,
// focus and legibility. No vision API, no server, no photos.
// Usage: bun build.mjs && npx tsx e2e-judge.mts
import { chromium, devices, type Page } from "playwright";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const FILE = pathToFileURL(join(here, "dist/index.html")).href;
const results: boolean[] = []; const errs: string[] = [];
const check = (name: string, ok: unknown, detail = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + String(detail).slice(0, 170) : ""}`); };

const focusName = (p: Page) => p.evaluate(() => {
  const e = document.activeElement as HTMLElement | null;
  return !e || e === document.body ? "<body>" : (e.getAttribute("aria-label") || e.innerText || e.getAttribute("placeholder") || e.tagName).replace(/\s+/g, " ").trim();
});
async function tabTo(p: Page, re: RegExp, max = 120) {
  for (let i = 1; i <= max; i++) { await p.keyboard.press("Tab"); if (re.test(await focusName(p))) return i; }
  return -1;
}
/** visible schematic text, part symbols and confirmation halos that a probe pill covers by more than 1 px */
const pillOverlaps = (p: Page) => p.evaluate(() => {
  const svg = document.querySelector('[role=group][aria-label^="Schematic:"]')!;
  // (no named helpers in here: tsx would inject __name, which the page does not define)
  const pills = [...svg.querySelectorAll("g.ghost rect.ghostpill")].map((e) => e.getBoundingClientRect());
  const others = [...svg.querySelectorAll("text:not(.ghosttext), rect.halo, g.alive path")].map((e) => ({ n: (e.textContent || e.tagName).trim().slice(0, 12), b: e.getBoundingClientRect() }));
  const hits: string[] = [];
  for (const pb of pills) for (const o of others) {
    const x = Math.min(pb.right, o.b.right) - Math.max(pb.left, o.b.left), y = Math.min(pb.bottom, o.b.bottom) - Math.max(pb.top, o.b.top);
    if (x > 1 && y > 1) hits.push(o.n);
  }
  return { pills: pills.length, hits };
});

const b = await chromium.launch();
try {
  // 1. Keyboard only, phone width, starting at the landing page
  for (const W of [390, 1366]) {
    const p = await (await b.newContext({ viewport: { width: W, height: 844 } })).newPage(); p.on("pageerror", (e) => errs.push(e.message));
    const L = `[keyboard ${W}px]`;
    await p.goto(FILE); await p.waitForTimeout(600);
    check(`${L} landing links to the Wheatstone sample`, (await tabTo(p, /^Open the Wheatstone bridge sample$/)) > 0);
    await p.keyboard.press("Enter"); await p.waitForTimeout(700);
    check(`${L} link opens the bridge and focuses its title`, (await p.evaluate(() => location.hash)) === "#/workspace/sample/bridge" && (await focusName(p)) === "Wheatstone bridge");
    const steps = await p.locator(".trythis li").allInnerTexts();
    check(`${L} "Try this" shows the three steps without the runbook`, steps.length === 3 && /R4/.test(steps[0]) && /R2/.test(steps[1]) && /Check/.test(steps[2]), steps.join(" | "));
    check(`${L} R4 reachable by Tab`, (await tabTo(p, /^R4, .*needs confirmation/)) > 0);
    await p.keyboard.press("Enter"); await p.waitForTimeout(300);
    check(`${L} 10 kΩ choice reachable by Tab`, (await tabTo(p, /^10 kΩ/)) > 0);
    await p.keyboard.press("Enter"); await p.waitForTimeout(400);
    const after = await focusName(p);
    check(`${L} focus stays in the inspector after resolving R4 (not <body>)`, after === "Circuit confirmed", after);
    check(`${L} Parts list tab reachable`, (await tabTo(p, /^Parts list$/)) > 0);
    await p.keyboard.press("Enter"); await p.waitForTimeout(300);
    check(`${L} R2 value field reachable`, (await tabTo(p, /R2 value/i)) > 0);
    await p.keyboard.press("ControlOrMeta+a"); await p.keyboard.type("1k"); await p.keyboard.press("Enter"); await p.waitForTimeout(400);
    check(`${L} answer field reachable`, (await tabTo(p, /^e\.g\./)) > 0);
    await p.keyboard.type("5.19"); await p.keyboard.press("Enter"); await p.waitForTimeout(400);
    const verdict = (await p.locator(".check").innerText()).replace(/\s+/g, " ");
    check(`${L} Enter grades the answer: 5.19 V matches`, /Matches the preview simulation \(5\.19 V\)/.test(verdict), verdict);
    const ring = await p.evaluate(() => { const e = document.activeElement as HTMLElement; const s = getComputedStyle(e); return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 1; });
    check(`${L} focused field shows a focus ring`, ring);
    await p.context().close();
  }

  // 2. Probe pills stay clear of part labels and symbols at phone widths (they covered R2's value before)
  for (const [label, opts] of [["360px", { viewport: { width: 360, height: 780 } }], ["390px", { viewport: { width: 390, height: 844 } }], ["Pixel 7", devices["Pixel 7"]], ["desktop", { viewport: { width: 1366, height: 900 } }]] as const) {
    const p = await (await b.newContext(opts)).newPage(); p.on("pageerror", (e) => errs.push(e.message));
    await p.goto(FILE + "#/workspace/sample/bridge"); await p.waitForTimeout(700);
    const o = await pillOverlaps(p);
    check(`[${label}] node a/b pills do not cover labels or symbols`, o.pills === 2 && o.hits.length === 0, o.hits.join(", "));
    check(`[${label}] no horizontal scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.context().close();
  }
} finally {
  await b.close();
}
check("no page errors", errs.length === 0, errs.join("; "));
const passed = results.filter(Boolean).length;
console.log(`\nFirst-time judge checks: ${passed}/${results.length} passed`);
if (passed !== results.length) process.exit(1);
