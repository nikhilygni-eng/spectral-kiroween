// Checks the .kiro hooks and MCP settings shipped in the judge release (authored by Claude).
// This does NOT run Kiro. It reads each hook and MCP server definition, checks that every command
// refers to scripts and files that ship here, and with --run executes them the way a hook would.
// Usage: node scripts/check-kiro-config.mjs [--run] [--only <name,...>] [--report <dir>]
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const run = args.includes("--run");
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const only = opt("--only")?.split(",");
const reportDir = opt("--report");
const root = resolve(".");
const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts ?? {};
const rows = [];
let failed = 0;

function staticProblems(cmd) {
  const p = [];
  for (const s of cmd.matchAll(/npm run (?:--silent )?([\w:.-]+)/g)) if (!(s[1] in scripts)) p.push(`npm script "${s[1]}" is not in package.json`);
  for (const s of cmd.matchAll(/(?:^|\s)(?:node|bun|tsx)\s+([\w./-]+\.m?[jt]s)/g)) if (!existsSync(s[1])) p.push(`${s[1]} is missing`);
  if (/(^|\s)git\s/.test(cmd)) p.push("needs a git repository");
  return p;
}
const tail = (s, n = 6) => s.trim().split("\n").slice(-n).join("\n");

// ---- hooks
for (const f of readdirSync(".kiro/hooks").filter((n) => n.endsWith(".json")).sort()) {
  for (const h of JSON.parse(readFileSync(join(".kiro/hooks", f), "utf8")).hooks) {
    const id = f.replace(/\.json$/, "");
    if (only && !only.includes(id)) continue;
    const row = { kind: "hook", id, name: h.name, trigger: h.trigger, enabled: h.enabled !== false, action: h.action.type };
    if (h.action.type !== "command") {
      Object.assign(row, { command: "(Kiro agent prompt)", result: "not runnable outside Kiro" });
      rows.push(row); continue;
    }
    row.command = h.action.command;
    const probs = staticProblems(row.command);
    if (probs.length) { Object.assign(row, { result: `BROKEN: ${probs.join("; ")}` }); failed++; rows.push(row); continue; }
    if (!run) { row.result = "static check OK"; rows.push(row); continue; }
    const t0 = Date.now();
    const r = spawnSync("sh", ["-c", row.command], { cwd: root, encoding: "utf8", env: process.env, maxBuffer: 64 << 20, timeout: (h.timeout ?? 300) * 1000 });
    const out = `${r.stdout ?? ""}\n${r.stderr ?? ""}`;
    Object.assign(row, { exitCode: r.status, seconds: Math.round((Date.now() - t0) / 100) / 10, output: tail(out, 8) });
    const tests = [...out.matchAll(/^# (tests|pass|fail|skipped) (\d+)/gm)].map((m) => `${m[1]} ${m[2]}`).join(", ");
    const demo = out.match(/Demo rehearsal: \d+\/\d+ passed/)?.[0];
    const skipped = /OPTIONAL CHECK SKIPPED/.test(out);
    row.result = r.status === 0 ? `PASS${skipped ? " (optional check skipped: private kit absent)" : ""}${demo ? `; ${demo}` : ""}${tests ? `; ${tests}` : ""}` : `FAIL (exit ${r.status})`;
    // Disabled hooks run too: an optional check must explain itself and exit 0 when its input is absent.
    if (r.status !== 0) failed++;
    rows.push(row);
  }
}

// ---- MCP servers
const mcp = JSON.parse(readFileSync(".kiro/settings/mcp.json", "utf8")).mcpServers ?? {};
for (const [id, s] of Object.entries(mcp)) {
  if (only && !only.includes(`mcp:${id}`)) continue;
  const row = { kind: "mcp", id, name: id, enabled: !s.disabled, command: [s.command, ...(s.args ?? [])].join(" ") };
  const missing = (s.args ?? []).filter((a) => /\.m?[jt]s$/.test(a) && !existsSync(a));
  if (missing.length) { Object.assign(row, { result: `BROKEN: ${missing.join(", ")} missing` }); failed++; rows.push(row); continue; }
  if (!run) { row.result = "static check OK"; rows.push(row); continue; }
  const env = { ...process.env, ...Object.fromEntries(Object.entries(s.env ?? {}).map(([k, v]) => [k, String(v).replaceAll("${workspaceFolder}", root)])) };
  row.result = await new Promise((done) => {
    const child = spawn(s.command, s.args ?? [], { cwd: root, env, stdio: ["pipe", "pipe", "pipe"] });
    let buf = ""; const waiting = new Map(); let n = 0;
    child.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiting.get(m.id)?.(m); } });
    const rpc = (method, params) => new Promise((r) => { const id2 = ++n; waiting.set(id2, r); child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: id2, method, params }) + "\n"); });
    const timer = setTimeout(() => { child.kill(); done("FAIL: no response within 20 s"); }, 20_000);
    (async () => {
      const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "check-kiro-config", version: "1" } });
      const tools = (await rpc("tools/list", {})).result.tools.map((t) => t.name);
      const v = (await rpc("tools/call", { name: "bench_verify", arguments: {} })).result;
      const text = v.content[0].text;
      let summary;
      if (!v.isError) { const j = JSON.parse(text); summary = `bench_verify ${j.ok}/${j.total} files verified against the pinned archive`; }
      else if (/archive not found/i.test(text)) summary = "bench_verify: archive not found (expected: the private kit is not in this bundle)";
      else { summary = `bench_verify error: ${text.slice(0, 120)}`; failed++; }
      clearTimeout(timer); child.kill();
      done(`PASS: ${init.result.serverInfo.name} ${init.result.serverInfo.version}; tools ${tools.join(", ")}; ${summary}`);
    })().catch((e) => { clearTimeout(timer); child.kill(); failed++; done(`FAIL: ${e.message}`); });
  });
  rows.push(row);
}

const header = [
  "# .kiro configuration check (judge release)", "",
  "Produced by `scripts/check-kiro-config.mjs`. It checks and runs the configured commands with Node and npm. **It does not run Kiro, and no Kiro session is implied.**",
  `Mode: ${run ? "executed (--run)" : "static"}. Node ${process.version}. ${failed ? `**${failed} problem(s).**` : "No problems."}`, "",
  "| Kind | Id | Enabled | Command | Result |", "|---|---|---|---|---|",
  ...rows.map((r) => `| ${r.kind} | ${r.id} | ${r.enabled ? "yes" : "no (optional)"} | \`${r.command.replaceAll("|", "\\|")}\` | ${r.result} |`), "",
];
console.log(header.join("\n"));
if (reportDir) {
  mkdirSync(reportDir, { recursive: true });
  writeFileSync(join(reportDir, "KIRO_CONFIG_CHECK.md"), header.join("\n") + "\n## Output tails\n\n" + rows.filter((r) => r.output).map((r) => `### ${r.id}\n\`\`\`\n${r.output}\n\`\`\``).join("\n\n") + "\n");
  writeFileSync(join(reportDir, "kiro-config-check.json"), JSON.stringify({ run, kiroSession: false, failed, rows }, null, 2) + "\n");
}
process.exit(failed ? 1 : 0);
