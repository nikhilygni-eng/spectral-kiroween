// Spectral core prototype — authored by Claude (Anthropic), not by Kiro.
// SPICE engineering-notation parsing and formatting.
//
// SPICE suffixes are case-insensitive. The classic trap: "M"/"m" means MILLI,
// and mega is "MEG". A recogniser that reads "1M" for a 1-megaohm resistor will
// produce a 1-milliohm resistor in ngspice. We follow SPICE semantics exactly
// and expose `parseValue` so the UI can warn when the user types "M".

const SUFFIXES: Array<[string, number]> = [
  // longest first so "meg" wins over "m" and "mil" over "m"
  ["meg", 1e6],
  ["mil", 25.4e-6],
  ["t", 1e12],
  ["g", 1e9],
  ["k", 1e3],
  ["m", 1e-3],
  ["u", 1e-6],
  ["µ", 1e-6],
  ["n", 1e-9],
  ["p", 1e-12],
  ["f", 1e-15],
];

export interface ParsedValue {
  value: number;
  /** true when the text used a bare "M"/"m" suffix (SPICE milli), a common mega mistake */
  ambiguousMega: boolean;
}

const NUM_RE = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([a-zµ]*)$/i;

/** Parse a SPICE number like "4.7k", "10u", "1meg", "2.2kohm", "100nF". Returns null if invalid. */
export function parseValueDetailed(text: string): ParsedValue | null {
  const t = text.trim();
  const m = NUM_RE.exec(t);
  if (!m) return null;
  const base = Number(m[1]);
  if (!Number.isFinite(base)) return null;
  const tail = m[2]; // keep original case to detect "M"
  const lower = tail.toLowerCase();
  if (lower === "") return { value: base, ambiguousMega: false };
  for (const [suf, mult] of SUFFIXES) {
    if (lower.startsWith(suf)) {
      // SPICE ignores trailing unit letters (e.g. "kohm", "uF", "V")
      const ambiguousMega = suf === "m" && tail[0] === "M" && !lower.startsWith("meg");
      return { value: base * mult, ambiguousMega };
    }
  }
  // No scale suffix but unit letters (e.g. "10V", "5ohm", "3A"): SPICE ignores them.
  if (/^[a-z]+$/i.test(tail)) return { value: base, ambiguousMega: false };
  return null;
}

export function parseValue(text: string): number | null {
  return parseValueDetailed(text)?.value ?? null;
}

const FMT: Array<[number, string]> = [
  [1e12, "T"],
  [1e9, "G"],
  [1e6, "Meg"],
  [1e3, "k"],
  [1, ""],
  [1e-3, "m"],
  [1e-6, "u"],
  [1e-9, "n"],
  [1e-12, "p"],
  [1e-15, "f"],
];

/**
 * Format a number in SPICE notation that `parseValue` reads back to the same
 * double within 1e-12 relative error. Uses up to 12 significant digits.
 */
export function formatSpice(v: number): string {
  if (!Number.isFinite(v)) throw new RangeError(`cannot format non-finite value ${v}`);
  if (v === 0) return "0";
  const a = Math.abs(v);
  for (const [mult, suf] of FMT) {
    if (a >= mult * 0.9999999999995) {
      const scaled = v / mult;
      return `${trimNum(scaled)}${suf}`;
    }
  }
  return v.toExponential(11).replace(/\.?0+e/, "e");
}

function trimNum(x: number): string {
  // 12 significant digits, strip trailing zeros
  let s = x.toPrecision(12);
  if (s.includes("e")) return s;
  if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.$/, "");
  return s;
}

/** Human display with SI prefix and unit, e.g. 0.0047 A -> "4.70 mA". */
export function formatSI(v: number, unit: string, digits = 3): string {
  if (!Number.isFinite(v)) return `— ${unit}`;
  if (v === 0) return `0 ${unit}`;
  const prefixes: Array<[number, string]> = [
    [1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"], [1e-12, "p"],
  ];
  const a = Math.abs(v);
  for (const [m, p] of prefixes) {
    if (a >= m * 0.9995) {
      let t = (v / m).toPrecision(digits);
      if (t.includes("e")) t = String(Number(t)); // 300 with 2 digits -> "300", not "3.0e+2"
      return `${t} ${p}${unit}`;
    }
  }
  return `${v.toExponential(2)} ${unit}`;
}
