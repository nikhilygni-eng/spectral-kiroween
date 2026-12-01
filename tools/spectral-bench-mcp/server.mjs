#!/usr/bin/env node
// spectral-bench MCP server — authored by Claude (Anthropic), not by Kiro.
// Dependency-free MCP server over stdio (newline-delimited JSON-RPC 2.0).
//
// Purpose: let Kiro (or any MCP client) inspect the FROZEN Spectral benchmark
// without being able to modify it. Every tool is read-only with respect to the
// benchmark directory. ngspice runs in a temp directory.
//
// Config (env), archive mode (the real frozen kit v1.1.1, which ships no internal checksum file):
//   SPECTRAL_BENCH_ARCHIVE         path of the frozen kit ZIP
//   SPECTRAL_BENCH_ARCHIVE_SHA256  its pinned SHA-256 (the checksum source). Every tool call re-hashes the
//                                  ZIP and refuses to answer on a mismatch. Files are read from the archive.
//   SPECTRAL_BENCH_ROOT            optional extracted copy; bench_verify checks every file against the archive
// Manifest mode (synthetic kits that carry their own checksum file):
//   SPECTRAL_BENCH_ROOT      absolute path of the benchmark kit (required)
//   SPECTRAL_BENCH_MANIFEST  checksum manifest relative to root (default: SHA256SUMS)
//                            Formats accepted: sha256sum lines "<hex>  <path>" or
//                            JSON {"files":[{"path":..., "sha256":...}]}.
//   NGSPICE_BIN              ngspice executable (default: ngspice)
//   NGSPICE_TIMEOUT_MS       default 20000

import { createHash } from "node:crypto";
import { readFileSync, existsSync, mkdtempSync, writeFileSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, relative, isAbsolute, sep } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { createInterface } from "node:readline";

const PROTOCOL = "2025-06-18";
const ROOT = process.env.SPECTRAL_BENCH_ROOT ? resolve(process.env.SPECTRAL_BENCH_ROOT) : null;
const MANIFEST = process.env.SPECTRAL_BENCH_MANIFEST || "SHA256SUMS";
const ARCHIVE = process.env.SPECTRAL_BENCH_ARCHIVE ? resolve(process.env.SPECTRAL_BENCH_ARCHIVE) : null;
const ARCHIVE_SHA = (process.env.SPECTRAL_BENCH_ARCHIVE_SHA256 || "").toLowerCase();
const NGSPICE = process.env.NGSPICE_BIN || "ngspice";
const NGSPICE_TIMEOUT = Number(process.env.NGSPICE_TIMEOUT_MS || 20000);
const MAX_READ = 256 * 1024;

export function parseManifest(text) {
  const t = text.trim();
  if (t.startsWith("{")) {
    const j = JSON.parse(t);
    return (j.files || []).map((f) => ({ path: String(f.path), sha256: String(f.sha256).toLowerCase() }));
  }
  const out = [];
  for (const line of t.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith("#")) continue;
    const m = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line.trim());
    if (!m) throw new Error(`Unrecognised manifest line: ${line}`);
    out.push({ path: m[2].trim(), sha256: m[1].toLowerCase() });
  }
  return out;
}

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const PY_LIST = `import base64,hashlib,json,sys,zipfile
z=zipfile.ZipFile(sys.argv[1]); want=sys.argv[2] if len(sys.argv)>2 else None
if want is None:
    print(json.dumps([{"path":i.filename,"sha256":hashlib.sha256(z.read(i)).hexdigest(),"size":i.file_size} for i in z.infolist() if not i.is_dir()]))
else:
    print(base64.b64encode(z.read(want)).decode())`;

/** Archive mode: verify the ZIP against its pin before anything is read from it. */
function verifiedArchive() {
  if (!/^[0-9a-f]{64}$/.test(ARCHIVE_SHA)) throw new Error("SPECTRAL_BENCH_ARCHIVE_SHA256 must be the pinned 64-hex SHA-256 of the archive.");
  if (!existsSync(ARCHIVE)) throw new Error(`Benchmark archive not found: ${ARCHIVE}`);
  const got = sha256(readFileSync(ARCHIVE));
  if (got !== ARCHIVE_SHA) throw new Error(`Benchmark archive SHA-256 mismatch: got ${got}, pinned ${ARCHIVE_SHA}. Refusing to read it.`);
  return got;
}
function archiveEntries() {
  verifiedArchive();
  const r = spawnSync("python3", ["-I", "-c", PY_LIST, ARCHIVE], { encoding: "utf8", maxBuffer: 16 << 20 });
  if (r.status !== 0) throw new Error(`Could not read the archive: ${r.stderr.trim().slice(0, 200)}`);
  return JSON.parse(r.stdout);
}
function archiveRead(rel) {
  if (isAbsolute(rel) || rel.split(/[\\/]/).includes("..")) throw new Error(`Path not allowed: ${rel}`);
  if (!archiveEntries().some((e) => e.path === rel)) throw new Error(`Not in the archive: ${rel}`);
  const r = spawnSync("python3", ["-I", "-c", PY_LIST, ARCHIVE, rel], { encoding: "utf8", maxBuffer: 16 << 20 });
  if (r.status !== 0) throw new Error(`Could not read ${rel}: ${r.stderr.trim().slice(0, 200)}`);
  return Buffer.from(r.stdout.trim(), "base64");
}
function verifyArchiveMode() {
  const got = verifiedArchive();
  const entries = archiveEntries();
  const extracted = ROOT && existsSync(ROOT) ? ROOT : null;
  const results = entries.map((e) => {
    if (!extracted) return { path: e.path, status: "ok", source: "archive" };
    const abs = join(extracted, e.path);
    if (!existsSync(abs)) return { path: e.path, status: "missing" };
    const actual = sha256(readFileSync(abs));
    return { path: e.path, status: actual === e.sha256 ? "ok" : "mismatch", expected: e.sha256, actual };
  });
  const ok = results.filter((r) => r.status === "ok").length;
  return { source: "archive", archive: ARCHIVE, archiveSha256: got, pinned: ARCHIVE_SHA, extracted, total: results.length, ok, failed: results.length - ok, results };
}

function requireRoot() {
  if (!ROOT) throw new Error("SPECTRAL_BENCH_ROOT is not set.");
  if (!existsSync(ROOT)) throw new Error(`Benchmark root not found: ${ROOT}`);
  return ROOT;
}

function loadManifest() {
  const root = requireRoot();
  const p = join(root, MANIFEST);
  if (!existsSync(p)) throw new Error(`Manifest not found: ${MANIFEST}`);
  return parseManifest(readFileSync(p, "utf8"));
}

/** Resolve a manifest-listed path safely inside ROOT (no traversal, no symlink escape). */
function safePath(rel) {
  const root = realpathSync(requireRoot());
  if (isAbsolute(rel) || rel.split(/[\\/]/).includes("..")) throw new Error(`Path not allowed: ${rel}`);
  const listed = loadManifest().some((f) => f.path === rel);
  if (!listed) throw new Error(`Not in manifest: ${rel}`);
  const abs = realpathSync(join(root, rel));
  const r = relative(root, abs);
  if (r.startsWith("..") || isAbsolute(r) || r.split(sep).includes("..")) throw new Error(`Path escapes benchmark root: ${rel}`);
  return abs;
}

function verify() {
  const root = requireRoot();
  const files = loadManifest();
  const results = files.map((f) => {
    const abs = join(root, f.path);
    if (!existsSync(abs)) return { path: f.path, status: "missing" };
    const got = createHash("sha256").update(readFileSync(abs)).digest("hex");
    return { path: f.path, status: got === f.sha256 ? "ok" : "mismatch", expected: f.sha256, actual: got };
  });
  const ok = results.filter((r) => r.status === "ok").length;
  return { manifest: MANIFEST, total: results.length, ok, failed: results.length - ok, results };
}

function runNgspice(netlist) {
  return new Promise((resolveP) => {
    const dir = mkdtempSync(join(tmpdir(), "spectral-ngspice-"));
    const file = join(dir, "circuit.cir");
    writeFileSync(file, netlist);
    let out = "", err = "", done = false;
    const finish = (r) => { if (done) return; done = true; rmSync(dir, { recursive: true, force: true }); resolveP(r); };
    let child;
    try {
      child = spawn(NGSPICE, ["-b", file], { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      return finish({ ok: false, error: `Could not start ngspice: ${e.message}` });
    }
    const timer = setTimeout(() => { child.kill("SIGKILL"); finish({ ok: false, error: `ngspice timed out after ${NGSPICE_TIMEOUT} ms`, stdout: out.slice(-4000) }); }, NGSPICE_TIMEOUT);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(timer); finish({ ok: false, error: e.code === "ENOENT" ? `ngspice not found (NGSPICE_BIN=${NGSPICE}). Install ngspice or set NGSPICE_BIN.` : e.message }); });
    child.on("close", (code) => { clearTimeout(timer); finish({ ok: code === 0, exitCode: code, stdout: out.slice(-12000), stderr: err.slice(-4000) }); });
  });
}

const TOOLS = [
  { name: "bench_list", description: "List files in the frozen benchmark manifest (read-only).", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "bench_verify", description: "Recompute SHA-256 of every manifest file and report ok / mismatch / missing. Never modifies files.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  {
    name: "bench_read", description: "Read a text file that is listed in the manifest (max 256 KB). Paths outside the manifest are refused.",
    inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"], additionalProperties: false },
  },
  {
    name: "bench_run_ngspice", description: "Run ngspice in batch mode on a manifest netlist (by path) or on netlist text, in a temp dir. Returns stdout/stderr tail.",
    inputSchema: { type: "object", properties: { path: { type: "string" }, netlist: { type: "string" } }, additionalProperties: false },
  },
];

async function callTool(name, args = {}) {
  switch (name) {
    case "bench_list": return { files: ARCHIVE ? archiveEntries().map((e) => e.path) : loadManifest().map((f) => f.path) };
    case "bench_verify": return ARCHIVE ? verifyArchiveMode() : verify();
    case "bench_read": {
      const buf = ARCHIVE ? archiveRead(String(args.path)) : readFileSync(safePath(String(args.path)));
      if (buf.length > MAX_READ) throw new Error(`File too large (${buf.length} bytes).`);
      return { path: args.path, text: buf.toString("utf8") };
    }
    case "bench_run_ngspice": {
      if (!!args.path === !!args.netlist) throw new Error("Give exactly one of path or netlist.");
      const text = args.path ? (ARCHIVE ? archiveRead(String(args.path)).toString("utf8") : readFileSync(safePath(String(args.path)), "utf8")) : String(args.netlist);
      return runNgspice(text);
    }
    default: throw new Error(`Unknown tool: ${name}`);
  }
}

async function handle(msg) {
  const { id, method, params } = msg;
  if (method === "initialize")
    return { protocolVersion: params?.protocolVersion || PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: "spectral-bench", version: "0.2.0" } };
  if (method === "ping") return {};
  if (method === "tools/list") return { tools: TOOLS };
  if (method === "tools/call") {
    try {
      const r = await callTool(params?.name, params?.arguments);
      const isError = r && r.ok === false;
      return { content: [{ type: "text", text: JSON.stringify(r, null, 2) }], isError: !!isError };
    } catch (e) {
      return { content: [{ type: "text", text: String(e.message || e) }], isError: true };
    }
  }
  if (id === undefined) return undefined; // notification
  throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("server.mjs")) {
  const rl = createInterface({ input: process.stdin });
  rl.on("line", async (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }) + "\n"); }
    try {
      const result = await handle(msg);
      if (msg.id !== undefined && result !== undefined) process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }) + "\n");
    } catch (e) {
      if (msg.id !== undefined) process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, error: { code: e.code || -32603, message: e.message } }) + "\n");
    }
  });
}
