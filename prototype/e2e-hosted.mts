// Hosted-mode judge check (authored by Claude). Drives an ALREADY RUNNING deployment the way a judge would:
// opens the Wheatstone sample, reads the mode line, resolves R4, edits R2, cross-checks and grades.
//   MODE=server  BASE=http://127.0.0.1:8799/ npx tsx e2e-hosted.mts   # Spectral server, native ngspice, no vision key
//   MODE=static  BASE=http://127.0.0.1:8800/ npx tsx e2e-hosted.mts   # dist/index.html on any static host (no /api)
// Optional PASSCODE unlocks a passcode-protected server first. No vision API is called; no photos.
import { chromium, devices, type Page } from "playwright";

const BASE = (process.env.BASE || "").replace(/\/?$/, "/");
const MODE = process.env.MODE;
if (!BASE || (MODE !== "server" && MODE !== "static")) { console.error("set BASE=<url> and MODE=server|static"); process.exit(2); }
const results: boolean[] = []; const errs: string[] = [];
const check = (name: string, ok: unknown, detail = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + String(detail).replace(/\s+/g, " ").slice(0, 170) : ""}`); };
const txt = async (p: Page, sel: string) => (await p.locator(sel).first().innerText()).replace(/\s+/g, " ").trim();

async function judge(p: Page, L: string, tap: boolean) {
  const press = (l: ReturnType<Page["getByRole"]>) => (tap ? l.tap() : l.click());
  await p.goto(BASE + "#/workspace/sample/bridge");
  await p.waitForFunction(() => !/Looking for the Spectral server/.test(document.querySelector(".modeline")?.textContent ?? "x"), undefined, { timeout: 10_000 });
  const mode = await txt(p, ".modeline");
  const dm = await p.locator(".modeline").getAttribute("data-mode");
  if (MODE === "server") {
    check(`${L} mode line: server mode with native ngspice, photo reading off`, dm === "server-ngspice" && /Server mode/.test(mode) && /native ngspice/.test(mode) && /Photo reading is off \(no vision key\)/.test(mode), mode);
  } else {
    check(`${L} mode line: preview mode, no ngspice, no photo reading`, dm === "static" && /Preview mode/.test(mode) && /No ngspice cross-check and no photo reading/.test(mode), mode);
  }
  check(`${L} bridge sample opens with the "Try this" steps`, (await txt(p, "h1")) === "Wheatstone bridge" && (await p.locator(".trythis li").count()) === 3);
  if (!(await p.getByRole("button", { name: /^10 kΩ/ }).isVisible())) await press(p.getByRole("button", { name: /^R4,/ }));
  await press(p.getByRole("button", { name: /^10 kΩ/ })); await p.waitForTimeout(300);
  await press(p.getByRole("tab", { name: "Parts list" }));
  const r2 = p.getByLabel(/R2 value in/); await r2.fill("1k"); await r2.press("Enter"); await p.waitForTimeout(300);
  if (MODE === "server") {
    await press(p.getByRole("button", { name: /Cross-check with ngspice|Run again/ }));
    await p.waitForSelector(".stamp", { timeout: 20_000 });
    const stamp = await txt(p, ".stamp");
    check(`${L} judge sees "✓ Engines agree" on the edited bridge`, /✓ Engines agree/.test(stamp), stamp);
  }
  await p.locator("#ans").fill("5.19"); await p.locator(".check button.primary").click();
  await p.waitForFunction(() => !/Cross-checking…/.test(document.querySelector(".check")?.textContent ?? ""), undefined, { timeout: 20_000 });
  await p.waitForTimeout(300);
  const graded = await txt(p, ".check");
  check(`${L} 5.19 V matches`, /5\.19 V/.test(graded) && /Matches/.test(graded), graded);
  check(`${L} grade states its engines honestly`, MODE === "server" ? /cross-checked against native ngspice/i.test(graded) : /not cross-checked/.test(graded), graded);
  check(`${L} no horizontal scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

const b = await chromium.launch();
try {
  for (const [L, opts, tap] of [["[desktop]", { viewport: { width: 1366, height: 900 } }, false], ["[Pixel 7]", devices["Pixel 7"], true]] as const) {
    const ctx = await b.newContext(opts);
    if (process.env.PASSCODE) {
      const r = await ctx.request.post(BASE + "api/session", { data: { passcode: process.env.PASSCODE } });
      check(`${L} passcode accepted`, r.ok(), String(r.status()));
    }
    const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(e.message));
    await judge(p, `[${MODE}] ${L}`, tap);
    await ctx.close();
  }
} finally {
  await b.close();
}
check("no page errors", errs.length === 0, errs.join("; "));
const passed = results.filter(Boolean).length;
console.log(`\nHosted ${MODE} checks: ${passed}/${results.length} passed`);
if (passed !== results.length) process.exit(1);
