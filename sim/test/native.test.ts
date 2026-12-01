// Authored by Claude. Native ngspice backend tests.
// Real-engine tests run when ngspice is available (NGSPICE_BIN or PATH); with REQUIRE_NGSPICE=1 a
// missing ngspice is a FAILURE (CI), otherwise those tests are skipped with the reason printed.
// Classification tests use small fake "ngspice" scripts and always run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { simulateNative, runNetlistText, ngspiceVersion, parseWrdata, defaultBin } from "../src/ngspice.ts";
import { compareEngines, interp } from "../src/compare.ts";
import type { Circuit, Component } from "../../core/src/model.ts";
import { randomResistorNetwork } from "../../core/test/helpers.ts";

const BIN = defaultBin();
const version = await ngspiceVersion(BIN);
const need = process.env.REQUIRE_NGSPICE === "1";
if (!version && need) throw new Error(`REQUIRE_NGSPICE=1 but ngspice is not runnable (NGSPICE_BIN=${BIN})`);
const real = version ? test : test.skip;
console.log(version ? `# native engine: ${version} (${BIN})` : `# SKIPPING real-engine tests: ngspice not found (NGSPICE_BIN=${BIN})`);

const R = (id: string, a: string, b: string, v: number): Component => ({ id, kind: "R", nodes: [a, b], value: v });
const V = (id: string, a: string, b: string, v: number | Component["wave"]): Component => ({ id, kind: "V", nodes: [a, b], wave: typeof v === "number" ? { type: "dc", value: v } : v });
const C = (id: string, a: string, b: string, v: number): Component => ({ id, kind: "C", nodes: [a, b], value: v });
const L = (id: string, a: string, b: string, v: number): Component => ({ id, kind: "L", nodes: [a, b], value: v });
const I = (id: string, a: string, b: string, v: number): Component => ({ id, kind: "I", nodes: [a, b], wave: { type: "dc", value: v } });
const ckt = (...cs: Component[]): Circuit => ({ title: "t", components: cs });

// ------------------------------------------------ real engine
real("divider: ngspice matches closed form and SPICE sign convention", async () => {
  const r = await simulateNative(ckt(V("V1", "in", "0", 10), R("R1", "in", "out", 1e3), R("R2", "out", "0", 1e3)), { type: "op" });
  assert.ok(r.ok, JSON.stringify(!r.ok && r.error));
  if (!r.ok) return;
  assert.ok(Math.abs((r.voltages.out as number) - 5) < 1e-9);
  assert.ok(Math.abs((r.branchCurrents.V1 as number) + 5e-3) < 1e-12, "delivering source has negative current");
});

real("op agreement: bridge, current source, inductor short, capacitor open (≤ 1e-6)", async () => {
  const circuits = [
    ckt(V("V1", "t", "0", 10), R("R1", "t", "a", 1e3), R("R2", "a", "0", 2e3), R("R3", "t", "b", 5e3), R("R4", "b", "0", 10e3), R("R5", "a", "b", 470)),
    ckt(I("I1", "0", "n", 2e-3), R("R1", "n", "0", 1e3), R("R2", "n", "m", 4.7e3), R("R3", "m", "0", 1e3)),
    ckt(V("V1", "a", "0", 9), R("R1", "a", "b", 1e3), L("L1", "b", "c", 1e-3), R("R2", "c", "0", 2e3), C("C1", "b", "0", 1e-6)),
  ];
  for (const c of circuits) {
    const cmp = await compareEngines(c, { type: "op" });
    assert.ok(cmp.ok && cmp.agrees, cmp.note);
  }
});

real("property: 150 random resistor networks — native ngspice and preview agree to 1e-6", async () => {
  let worst = 0;
  for (let seed = 1; seed <= 150; seed++) {
    const cmp = await compareEngines(randomResistorNetwork(seed), { type: "op" });
    assert.ok(cmp.ok, `seed ${seed}: ${cmp.note}`);
    assert.ok(cmp.agrees, `seed ${seed}: ${cmp.note}`);
    worst = Math.max(worst, cmp.maxRelDiff);
  }
  console.log(`# worst relative difference over 150 networks: ${worst.toExponential(2)}`);
});

real("transient: RC charging and RL rise agree with preview within 1 % and with closed form within 0.5 %", async () => {
  const rc = ckt(V("V1", "a", "0", { type: "pulse", v1: 0, v2: 5, td: 0, tr: 1e-6, tf: 1e-6, pw: 1, per: 0 }), R("R1", "a", "b", 1e3), C("C1", "b", "0", 1e-6));
  const cmp = await compareEngines(rc, { type: "tran", step: 1e-6, stop: 5e-3 });
  assert.ok(cmp.ok && cmp.agrees, cmp.note);
  const n = cmp.native;
  assert.ok(n.ok);
  if (n.ok) {
    const T = n.time!, vb = n.voltages.b as number[];
    for (const t of [1e-3, 2e-3, 3e-3]) {
      const want = 5 * (1 - Math.exp(-(t - 0.5e-6) / 1e-3));
      assert.ok(Math.abs(interp(T, vb, t) - want) < 0.005 * 5, `t=${t}: ${interp(T, vb, t)} vs ${want}`);
    }
  }
  const rl = ckt(V("V1", "a", "0", { type: "pulse", v1: 0, v2: 1, td: 0, tr: 1e-7, tf: 1e-7, pw: 1, per: 0 }), R("R1", "a", "b", 100), L("L1", "b", "0", 10e-3));
  const c2 = await compareEngines(rl, { type: "tran", step: 1e-7, stop: 4e-4 });
  assert.ok(c2.ok && c2.agrees, c2.note);
});

real("Spectral's RC homework sample (pulse + load) agrees within 1 %", async () => {
  const c = ckt(V("V1", "in", "0", { type: "pulse", v1: 0, v2: 5, td: 0.5e-3, tr: 1e-6, tf: 1e-6, pw: 3e-3, per: 0 }), R("R1", "in", "out", 1e3), C("C1", "out", "0", 1e-6), R("R2", "out", "0", 4.7e3));
  const cmp = await compareEngines(c, { type: "tran", step: 5e-6, stop: 6e-3 });
  assert.ok(cmp.ok && cmp.agrees, cmp.note);
});

real("invalid circuit is refused before ngspice is started", async () => {
  const r = await simulateNative(ckt(V("V1", "a", "b", 1), R("R1", "a", "b", 1)), { type: "op" });
  assert.ok(!r.ok && r.error.code === "INVALID_CIRCUIT" && r.error.issues!.length > 0);
});

real("raw netlist errors and singular matrices are classified, not crashed", async () => {
  const bad = await runNetlistText("* junk\nR1 a 0 1k\nXQ foo bar baz\n.op\n.end\n", ["v(a)"]);
  assert.ok(!bad.ok && bad.error.code === "NETLIST_ERROR", JSON.stringify(!bad.ok && bad.error.code));
  const loop = await runNetlistText("* loop\nV1 a 0 DC 1\nV2 a 0 DC 2\n.op\n.end\n", ["v(a)"]);
  // REGRESSION: the trailing "no such vector" symptom must not mask the real cause
  assert.ok(!loop.ok && loop.error.code === "SINGULAR", JSON.stringify(!loop.ok && loop.error.code));
});

real("hard timeout kills ngspice", async () => {
  const t0 = Date.now();
  const r = await runNetlistText("* slow\nV1 a 0 SIN(0 1 1meg)\nR1 a b 1k\nC1 b 0 1n\n.tran 1p 10m\n.end\n", ["v(b)"], { timeoutMs: 300 });
  assert.ok(!r.ok && r.error.code === "TIMEOUT", JSON.stringify(!r.ok && r.error.code));
  assert.ok(Date.now() - t0 < 3000);
});

real("input .control blocks are stripped (no command injection via netlists)", async () => {
  const r = await runNetlistText("* evil\nV1 a 0 DC 1\nR1 a 0 1k\n.control\nshell touch /tmp/spectral-pwned\n.endc\n.op\n.end\n", ["v(a)"]);
  assert.ok(r.ok);
  const { existsSync } = await import("node:fs");
  assert.equal(existsSync("/tmp/spectral-pwned"), false);
});

real("names differing only by case are refused (SPICE is case-insensitive)", async () => {
  const r = await simulateNative(ckt(V("V1", "a", "0", 1), R("R1", "a", "A", 1), R("R2", "A", "0", 1)), { type: "op" });
  assert.ok(!r.ok && r.error.code === "NAME_COLLISION");
});

// ------------------------------------------------ always-on: parsing + classification with fakes
test("wrdata parser: ngspice-26 pair format, single-scale with header, no-scale", () => {
  assert.deepEqual(parseWrdata(" 0 1 0 2\n 1 3 1 4\n", 2), { scale: [0, 1], columns: [[1, 3], [2, 4]] });
  assert.deepEqual(parseWrdata("time v(a) v(b)\n0 1 2\n1 3 4\n", 2), { scale: [0, 1], columns: [[1, 3], [2, 4]] });
  assert.deepEqual(parseWrdata("5 6\n", 2), { scale: [0], columns: [[5], [6]] });
  assert.equal(parseWrdata("1 2 3 4 5\n", 2), null);
  assert.equal(parseWrdata("", 1), null);
});

function fake(script: string): string {
  const dir = mkdtempSync(join(tmpdir(), "fake-ngspice-"));
  const p = join(dir, "ngspice");
  writeFileSync(p, `#!/bin/sh\nif [ "$1" = "-v" ]; then echo "ngspice compiled from ngspice revision 99"; exit 0; fi\n${script}\n`);
  chmodSync(p, 0o755);
  return p;
}

test("fake engine: missing binary -> NOT_INSTALLED", async () => {
  const r = await runNetlistText("* x\nR1 a 0 1\n.op\n.end\n", ["v(a)"], { bin: "/nonexistent/ngspice" });
  assert.ok(!r.ok && r.error.code === "NOT_INSTALLED");
});
test("fake engine: 'timestep too small' -> CONVERGENCE (exit code 0 is not trusted)", async () => {
  const r = await runNetlistText("* x\nR1 a 0 1\n.op\n.end\n", ["v(a)"], { bin: fake(`echo "doAnalyses: TRAN:  Timestep too small; time = 1e-9"; exit 0`) });
  assert.ok(!r.ok && r.error.code === "CONVERGENCE");
});
test("fake engine: failed analysis followed by 'no such vector' is SINGULAR, not NETLIST_ERROR", async () => {
  const r = await runNetlistText("* x\nR1 a 0 1\n.op\n.end\n", ["v(a)"], { bin: fake(`echo "Warning: singular matrix: check nodes v1#branch"; echo "Warning: source stepping failed"; echo "doAnalyses: iteration limit reached"; echo "Error: no such vector v(a)"`) });
  assert.ok(!r.ok && r.error.code === "SINGULAR", JSON.stringify(!r.ok && r.error.code));
});
test("fake engine: unknown device -> NETLIST_ERROR; singular + no data -> SINGULAR; silence -> NO_OUTPUT", async () => {
  const a = await runNetlistText("* x\nR1 a 0 1\n.op\n.end\n", ["v(a)"], { bin: fake(`echo "Error: unknown subckt: x1"`) });
  assert.ok(!a.ok && a.error.code === "NETLIST_ERROR");
  const b = await runNetlistText("* x\nR1 a 0 1\n.op\n.end\n", ["v(a)"], { bin: fake(`echo "Warning: singular matrix: check node a"`) });
  assert.ok(!b.ok && b.error.code === "SINGULAR");
  const c = await runNetlistText("* x\nR1 a 0 1\n.op\n.end\n", ["v(a)"], { bin: fake(`true`) });
  assert.ok(!c.ok && c.error.code === "NO_OUTPUT");
});
test("fake engine: runaway output -> OUTPUT_TOO_LARGE; hang -> TIMEOUT", async () => {
  const big = await runNetlistText("* x\nR1 a 0 1\n.op\n.end\n", ["v(a)"], { bin: fake(`yes spam | head -c 200000`), maxOutputBytes: 10_000 });
  assert.ok(!big.ok && big.error.code === "OUTPUT_TOO_LARGE");
  const hang = await runNetlistText("* x\nR1 a 0 1\n.op\n.end\n", ["v(a)"], { bin: fake(`sleep 5`), timeoutMs: 200 });
  assert.ok(!hang.ok && hang.error.code === "TIMEOUT");
});
test("fake engine: newer-ngspice output file name and header are accepted", async () => {
  const r = await runNetlistText("* x\nR1 a 0 1\n.op\n.end\n", ["v(a)", "v(b)"], { bin: fake(`printf "v(a) v(b)\\n0 1.5 2.5\\n" > out.txt`) });
  assert.ok(r.ok, JSON.stringify(!r.ok && r.error));
  if (r.ok) assert.deepEqual(r.columns, [[1.5], [2.5]]);
});
test("unsafe vector expressions are refused", async () => {
  const r = await runNetlistText("* x\nR1 a 0 1\n.op\n.end\n", ["v(a); shell rm -rf /"], { bin: fake("true") });
  assert.ok(!r.ok && r.error.code === "NETLIST_ERROR");
});

test("V6 regression: a broken or non-ngspice binary is NOT reported as installed", async () => {
  const raw = (body: string) => { const d = mkdtempSync(join(tmpdir(), "raw-ngspice-")); const f = join(d, "ngspice"); writeFileSync(f, `#!/bin/sh\n${body}\n`); chmodSync(f, 0o755); return f; };
  assert.equal(await ngspiceVersion(raw(`echo "sh: 2: exec: ngspice: not found" >&2; exit 127`)), null);
  assert.equal(await ngspiceVersion(raw(`echo "Some Other Simulator 3.1"; exit 0`)), null);
  assert.equal(await ngspiceVersion(raw(`echo "******"; echo "** ngspice-42 : Circuit level simulation program"; exit 0`)), "ngspice 42");
  const c: Circuit = { title: "d", components: [{ id: "V1", kind: "V", nodes: ["a", "0"], wave: { type: "dc", value: 1 } }, { id: "R1", kind: "R", nodes: ["a", "0"], value: 1 }] };
  const r = await simulateNative(c, { type: "op" }, { bin: join(tmpdir(), "definitely-not-here-ngspice") });
  assert.equal(r.ok, false); assert.equal(!r.ok && r.error.code, "NOT_INSTALLED");
});
