// OPTIONAL frozen-benchmark check for the judge release (authored by Claude). The frozen v1.1.1
// kit is private and NOT part of this bundle. If you have it, this verifies the archive's SHA-256
// against the pinned value, read-only. Without it, it explains how to enable the check and exits 0
// (or 2 with --require).
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

const PINNED = "97f5e87757895acb3c4ed79bb43402cc163c6d6a8214fed6b23c1d09fc57328a";
const kit = process.env.SPECTRAL_FROZEN_KIT || "bench/incoming/Spectral_benchmark_kit_v1.1.1.zip";
if (!existsSync(kit)) {
  console.log([
    `OPTIONAL CHECK SKIPPED: the private frozen benchmark kit is not in this bundle (looked for ${kit}).`,
    "If you have been given it: put it at bench/incoming/Spectral_benchmark_kit_v1.1.1.zip, or set SPECTRAL_FROZEN_KIT, and run this again.",
    "Then set enabled to true in .kiro/hooks/frozen-kit-guard.json, and disabled to false in .kiro/settings/mcp.json.",
  ].join("\n"));
  process.exit(process.argv.includes("--require") ? 2 : 0);
}
const got = createHash("sha256").update(readFileSync(kit)).digest("hex");
if (got !== PINNED) { console.error(`FROZEN KIT CHECK FAILED: ${kit} has SHA-256 ${got}, expected the pinned ${PINNED}.`); process.exit(1); }
console.log(`VERIFIED ${kit}: SHA-256 matches the pinned v1.1.1 archive (${PINNED}). Read-only; nothing extracted.`);
