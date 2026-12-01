// Judge-demo rehearsal (authored by Claude). Walks the exact steps of docs/JUDGE_DEMO.md on the built-in
// Wheatstone bridge sample and checks every number on screen against an independent nodal solve below.
// Part A: the offline single file (preview solver). Part B: the real Spectral server with native ngspice
// (required when REQUIRE_NGSPICE=1, as in CI). No vision API is used; no photos.
// Usage: bun build.mjs && [NGSPICE_BIN=/usr/bin/ngspice] npx tsx e2e-demo.mts
import { chromium, devices, type Page } from "playwright";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Server } from "node:http";
import { makeServer } from "../recognition/server/server.ts";

const here = dirname(fileURLToPath(import.meta.url));
const FILE = pathToFileURL(join(here, "dist/index.html")).href;
const results: Array<{ name: string; ok: boolean }> = []; const errs: string[] = [];
const check = (name: string, ok: unknown, detail = "") => { results.push({ name, ok: !!ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + String(detail).slice(0, 170) : ""}`); };

import { bars, BALANCED, EDITED, nodeIs, START, v3 } from "./demo-bridge.mts";

const txt = async (p: Page, sel: string) => (await p.locator(sel).first().innerText()).replace(/\s+/g, " ").trim();

async function rehearse(p: Page, label: string, tap: boolean) {
  const press = (l: ReturnType<Page["getByRole"]>) => (tap ? l.tap() : l.click());
  // Step 1: the sample loads, with one smudged reading to confirm.
  check(`${label} 1. bridge sample loads`, (await p.locator("h1").first().innerText()) === "Wheatstone bridge");
  check(`${label} 1. "6 parts · 1 to confirm"`, /6 parts · 1 to confirm/.test(await p.locator("main").innerText()));
  let s = await bars(p);
  check(`${label} 1. node a and b match the independent solve (${v3(START.a)}, ${v3(START.b)})`, nodeIs(s, "a", START.a) && nodeIs(s, "b", START.b), s);
  // Step 2: R4 is "1k or 10k (smudged)"; the inspector previews each answer; choose 10 kΩ.
  if (!(await p.getByRole("button", { name: /^10 kΩ/ }).isVisible())) await press(p.getByRole("button", { name: /^R4,/ }));
  const inspector = await p.locator("main").innerText();
  check(`${label} 2. R4 inspector: "58% sure · read as “1k or 10k (smudged)”"`, /58% sure · read as “1k or 10k \(smudged\)”/.test(inspector));
  check(`${label} 2. R4 choices preview the answer`, (await p.getByRole("button", { name: /^10 kΩ\s*answer 6\.67 V/ }).count()) === 1 && (await p.getByRole("button", { name: /^1 kΩ\s*answer 4\.97 V/ }).count()) === 1);
  await press(p.getByRole("button", { name: /^10 kΩ/ })); await p.waitForTimeout(300);
  s = await bars(p);
  check(`${label} 2. bridge balances: a = b = ${v3(BALANCED.a)}, no current in R5`, nodeIs(s, "a", BALANCED.a) && nodeIs(s, "b", BALANCED.b) && Math.abs(BALANCED.iR5) < 1e-12, s);
  check(`${label} 2. all readings confirmed`, /all confirmed/.test(await p.locator("main").innerText()));
  // Step 3: type a new value for R2 (2k -> 1k); results update.
  await press(p.getByRole("tab", { name: "Parts list" }));
  const r2 = p.getByLabel(/R2 value in/); await r2.fill("1k"); await r2.press("Enter"); await p.waitForTimeout(300);
  await press(p.getByRole("tab", { name: "Node voltages" })); await p.waitForTimeout(200);
  s = await bars(p);
  check(`${label} 3. after R2 = 1 kΩ: a = ${v3(EDITED.a)}, b = ${v3(EDITED.b)}`, nodeIs(s, "a", EDITED.a) && nodeIs(s, "b", EDITED.b), s);
}

async function grade(p: Page, label: string, answer: string, expect: RegExp) {
  await p.locator("#ans").fill(answer); await p.locator(".check button.primary").click();
  await p.waitForFunction(() => !/Cross-checking…/.test(document.querySelector(".check")?.textContent ?? ""), undefined, { timeout: 20_000 });
  await p.waitForTimeout(300);
  const t = await txt(p, ".check");
  check(`${label} 4. Check "${answer} V"`, expect.test(t), t);
  return t;
}

const b = await chromium.launch();
try {
  // ---------- Part A: the offline file, desktop and an emulated phone
  {
    const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } });
    const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(e.message));
    await p.goto(FILE + "#/workspace"); await p.waitForTimeout(800);
    await p.locator("#sample").selectOption("bridge"); await p.waitForTimeout(500); // as in the script: pick it from the sample list
    await rehearse(p, "[offline desktop]", false);
    await grade(p, "[offline desktop]", "5.19", new RegExp(`Matches the preview simulation \\(${EDITED.a.toPrecision(3)} V\\)`));
    await grade(p, "[offline desktop]", "6.67", /does not match|doesn.t match|differs|incorrect|wrong|✗/i);
    check("[offline desktop] honest about no second engine", /no second engine here, so it is not cross-checked/.test(await txt(p, ".check")));
    await ctx.close();
  }
  {
    const ctx = await b.newContext({ ...devices["Pixel 7"] });
    const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(e.message));
    await p.goto(FILE + "#/workspace/sample/bridge"); await p.waitForTimeout(800);
    await rehearse(p, "[offline Pixel 7 profile]", true);
    check("[offline Pixel 7 profile] no horizontal scroll", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await ctx.close();
  }

  // ---------- Part B: the real server with native ngspice
  const BIN = process.env.NGSPICE_BIN || "ngspice";
  let haveNgspice = false;
  try { execFileSync(BIN, ["--version"], { stdio: "pipe", timeout: 10_000 }); haveNgspice = true; } catch { /* not installed */ }
  if (!haveNgspice) {
    if (process.env.REQUIRE_NGSPICE === "1") check("[server] native ngspice is installed (REQUIRE_NGSPICE=1)", false, BIN);
    else console.log(`SKIP  [server] native ngspice cross-check: ${BIN} not found here (CI runs this part).`);
  } else {
    const s: Server = makeServer({ staticFile: join(here, "dist/index.html"), log: () => {}, ngspiceBin: BIN, rate: { capacity: 50, refillPerSec: 10 } });
    await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
    try {
      const url = `http://127.0.0.1:${(s.address() as { port: number }).port}/`;
      const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } });
      const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(e.message));
      await p.goto(url + "#/workspace/sample/bridge"); await p.waitForTimeout(900);
      await rehearse(p, "[server + ngspice]", false);
      const cross = p.getByRole("button", { name: /Cross-check with ngspice|Run again/ });
      await cross.click();
      await p.waitForSelector(".stamp", { timeout: 20_000 });
      const stamp = await txt(p, ".stamp");
      check("[server + ngspice] 4. engines agree on the edited bridge (\"✓ Engines agree\")", /✓ Engines agree/.test(stamp), stamp);
      check("[server + ngspice] 4. title block shows ngspice ✓", /ngspice ✓/.test(await txt(p, ".titleblk")));
      const graded = await grade(p, "[server + ngspice]", "5.19", new RegExp(`${EDITED.a.toPrecision(3)} V`));
      check("[server + ngspice] 4. the grade is cross-checked against native ngspice", /cross-checked against native ngspice/i.test(graded), graded);
      await ctx.close();
    } finally { s.closeAllConnections?.(); s.close(); }
  }
} finally {
  await b.close();
}
check("no page errors", errs.length === 0, errs.join("; "));
const passed = results.filter((r) => r.ok).length;
console.log(`\nDemo rehearsal: ${passed}/${results.length} passed`);
if (passed !== results.length || !existsSync(join(here, "dist/index.html"))) process.exit(1);
