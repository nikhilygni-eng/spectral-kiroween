// Authored by Claude.
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatSpice, parseValue, parseValueDetailed, formatSI } from "../src/index.ts";
import { close, rng } from "./helpers.ts";

test("parses SPICE suffixes", () => {
  const cases: Array<[string, number]> = [
    ["1k", 1e3], ["4.7k", 4700], ["2.2kohm", 2200], ["10u", 10e-6], ["10uF", 10e-6], ["100n", 100e-9],
    ["100nF", 100e-9], ["47p", 47e-12], ["1meg", 1e6], ["1MEG", 1e6], ["1Meg", 1e6], ["3m", 3e-3],
    ["5", 5], ["5V", 5], ["-12", -12], [".5", 0.5], ["1e3", 1000], ["2.5e-3", 2.5e-3], ["1G", 1e9], ["10µ", 10e-6],
  ];
  for (const [txt, want] of cases) {
    const got = parseValue(txt);
    assert.ok(got !== null && close(got, want), `${txt}: got ${got}, want ${want}`);
  }
});

test("REGRESSION: '1M' is milli in SPICE, and is flagged as ambiguous", () => {
  const p = parseValueDetailed("1M");
  assert.ok(p);
  assert.ok(close(p.value, 1e-3));
  assert.equal(p.ambiguousMega, true);
  assert.equal(parseValueDetailed("1m")!.ambiguousMega, false);
  assert.equal(parseValueDetailed("1Meg")!.ambiguousMega, false);
});

test("rejects garbage", () => {
  for (const t of ["", "k", "abc", "1..2", "1k2", "--1", "1 0"]) assert.equal(parseValue(t), null, t);
});

test("property: parseValue(formatSpice(x)) == x for 5000 random values", () => {
  const r = rng(20261125);
  for (let i = 0; i < 5000; i++) {
    const x = (r.next() < 0.5 ? -1 : 1) * r.logUniform(1e-14, 1e13);
    const s = formatSpice(x);
    const back = parseValue(s);
    assert.ok(back !== null && close(back, x, 1e-11), `x=${x} -> "${s}" -> ${back}`);
  }
});

test("formatSpice picks readable units", () => {
  assert.equal(formatSpice(4700), "4.7k");
  assert.equal(formatSpice(1e6), "1Meg");
  assert.equal(formatSpice(10e-6), "10u");
  assert.equal(formatSpice(0), "0");
  assert.throws(() => formatSpice(NaN));
});

test("formatSI", () => {
  assert.equal(formatSI(0.0047, "A"), "4.70 mA");
  assert.equal(formatSI(5, "V"), "5.00 V");
  // REGRESSION (found in UI review): no exponent notation inside SI display
  assert.equal(formatSI(300e-6, "s", 2), "300 µs");
  assert.equal(formatSI(600e-6, "s", 2), "600 µs");
  assert.equal(formatSI(2.5e-3, "s", 2), "2.5 ms");
});
