<!-- Written by Claude; describes Kiro's recorded work. The Kiro-written files are listed below. -->
# .kiro in the judge release

The steering files and most specs are Claude-authored. Kiro wrote the `benchmark-harness` spec and its Task 0 code (spec mode, 16 Nov), the bridge regression tests (29 Nov) and the `progress-stepper` logic, tests and spec (1 Dec, with the repo's `secret-scan` and `evidence-log-on-stop` hooks running); records in `docs/kiro-evidence/`. The other steering files and specs are Claude-authored.

The hooks and MCP settings in this bundle are adapted to what ships in it. Every command below runs from the bundle root:

| Hook | Runs | Status in this bundle |
|---|---|---|
| `core-and-sim-tests` | `npm run test:core && npm run test:sim` | Enabled. The tests ship here |
| `ui-checks` | `npm run build:ui && npm run test:demo` | Enabled. Replays the built-in Wheatstone bridge demo (33 checks with ngspice) |
| `secret-scan` | `npm run --silent check:secrets` | Enabled. Needs no git repository |
| `frozen-kit-guard` | `npm run --silent check:frozen-kit` | **Optional, disabled.** Needs the private frozen benchmark kit (see below) |
| `evidence-log-on-stop` | Kiro agent prompt | Only Kiro can run it. It appends to `KIRO_LOG.md` |

To check these commands without Kiro, run `npm run check:kiro` for a static check. Add `-- --run` to execute every command hook and the MCP handshake, and write a report.

## Optional: the private frozen benchmark kit
The frozen v1.1.1 benchmark kit, with its answer key, is **private and not in this bundle**. If you have been given it:
1. Put it at `bench/incoming/Spectral_benchmark_kit_v1.1.1.zip`, or set `SPECTRAL_FROZEN_KIT` to its path.
2. Run `npm run check:frozen-kit`. It must print `VERIFIED` (the archive's SHA-256 matches the pinned value).
3. To use the guard hook, set `"enabled": true` in `hooks/frozen-kit-guard.json`.
4. To use the `spectral-bench` MCP server, set `"disabled": false` in `settings/mcp.json`. The server re-checks the pinned SHA-256 on every call and reads files straight from the archive.

Without the kit, `check:frozen-kit` prints these instructions and exits 0. The MCP server, if started, answers with a clear "archive not found" error.
