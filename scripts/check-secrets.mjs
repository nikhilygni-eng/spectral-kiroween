// Secret scan for the judge release (authored by Claude). Scans project files (not node_modules,
// build output or an optional private kit ZIP) for credential-like strings and stray .env files.
// Exits 1 on any finding. It prints only the file and line, never the matched text.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.argv[2] ?? ".";
const SKIP = new Set(["node_modules", ".git", "dist", "demo-video"]);
const PATTERNS = [
  ["Anthropic-style API key", new RegExp(["sk", "ant", ""].join("-") + "[A-Za-z0-9_-]{20,}")],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
  ["AWS access key id", /\bAKIA[0-9A-Z]{16}\b/],
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
const findings = [];
const walk = (dir) => {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n), rel = relative(root, p).split("\\").join("/");
    const st = statSync(p);
    if (st.isDirectory()) { if (!SKIP.has(n)) walk(p); continue; }
    if (/(^|\/)\.env($|\.)/.test(rel) && !rel.endsWith(".env.example")) { findings.push(`${rel}: .env file`); continue; }
    if (st.size > 2_000_000 || /\.(zip|woff2?|png|jpe?g|pdf|mp4|webm)$/i.test(n)) continue;
    readFileSync(p, "utf8").split("\n").forEach((line, i) => {
      for (const [what, re] of PATTERNS) if (re.test(line)) findings.push(`${rel}:${i + 1}: ${what}`);
    });
  }
};
walk(root);
if (findings.length) { console.error(`Secret scan: ${findings.length} finding(s):\n- ${findings.join("\n- ")}`); process.exit(1); }
console.log("Secret scan: no credential-like strings or .env files found.");
