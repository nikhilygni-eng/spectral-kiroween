# Spectral: judge release (Kiroween 2026)

Spectral turns a hand-drawn circuit into one you can simulate and check, and refuses to grade when it isn't sure.

**Try it:** <https://spectral-judge.onrender.com>. It is free with no sign-in. Under "Judging?", open the Wheatstone bridge sample. The free host sleeps when idle, so the first visit can take about a minute. **Demo video:** <https://youtu.be/d84BVUamKy4>. This bundle holds the app, its server and the built-in Wheatstone bridge demo. The server runs **native ngspice** to cross-check the in-browser solver and needs **no vision API key**.

> **Not in this bundle:** the frozen benchmark kit and its answer key, benchmark tooling and reports, photos, labels and credentials.
> **Kiro:** in spec mode (16 Nov) Kiro wrote the benchmark harness's design, task plan and Task 0 code (`.kiro/specs/benchmark-harness/`, `docs/kiro-evidence/2026-11-16/task0-snapshot/`). In agent sessions on this app it wrote the bridge regression tests in `core/test/engine-check.test.ts` (29 Nov) and the progress-stepper logic, tests and spec (`prototype/src/progress.ts`, `.kiro/specs/progress-stepper/`, 1 Dec). Session records: `docs/kiro-evidence/`. The other `.kiro/` steering files and specs are Claude-authored.
> **Still pending:** real-photo recognition (no live vision call has been made) and physical-phone testing.
> **Judges:** see `docs/JUDGES.md`; architecture in `docs/ARCHITECTURE.md` and `docs/architecture.png`.
> **License:** MIT (see `LICENSE`). Fonts and dependencies keep their own licenses; see `THIRD_PARTY_NOTICES.md`.

## Requirements
- Node.js 22 and npm
- [Bun](https://bun.sh) 1.x, which builds the single-file UI
- ngspice, for example `sudo apt-get install ngspice` (Debian/Ubuntu) or `brew install ngspice` (macOS)
- For the automated demo check only: Playwright's Chromium (`npx playwright install chromium`)

## Run the demo with native ngspice
```sh
npm install
npm run build:ui                 # writes prototype/dist/index.html
npm run server                   # http://127.0.0.1:8787 — ngspice on, vision recognition off
```
`npm run server` (`serve.mjs`) removes `SPECTRAL_VISION_API_KEY` and `ANTHROPIC_API_KEY` from its environment, so no paid API can be called even if your shell sets them. Photo upload answers "Live recognition isn't configured". Set `NGSPICE_BIN` if ngspice isn't on your `PATH`.

Open <http://127.0.0.1:8787/> and follow **Open the Wheatstone bridge sample** under "Judging?". The sample shows its own three "Try this" steps, so you don't need this list:
1. The **Wheatstone bridge** opens, saying "6 parts · 1 to confirm". It is also in the sample list at the top.
2. Tap **R4**. It reads "58% sure · read as '1k or 10k (smudged)'", and each choice previews its answer. Choose **10 kΩ**: the bridge balances, and nodes a and b both read **6.67 V**.
3. Open **Parts list** and change R2 to `1k`. Back on **Node voltages**: a = **5.19 V**, b = **5.38 V**.
4. Press **Cross-check with ngspice**: "✓ Engines agree".
5. Type `6.67` and press **Check**: "Doesn't match. The preview simulation gives 5.19 V." Type `5.19`: "Matches the preview simulation (5.19 V) … Cross-checked: ngspice 44.2 agrees" (the version your server has installed)."

Without the server, you can open `prototype/dist/index.html` directly, or put it on any static host. Steps 1–3 and 5 work with the in-browser solver only, and the page says the grade is not cross-checked.

### What each mode offers (the line under the notice at the top of the app says which one you are in)
| Mode | How | Simulation | Photo reading |
|---|---|---|---|
| **Preview mode** | `prototype/dist/index.html` from disk or a static host | In-browser solver only; grades say "not cross-checked" | Off |
| **Server mode** | `npm run server` (this bundle) or the Docker image | In-browser solver, cross-checked by native ngspice before grading ("✓ Engines agree") | Off: no vision key (`serve.mjs` removes any) |

## Check it yourself
```sh
npm run test:core                              # circuit model, validator, solver, grader
REQUIRE_NGSPICE=1 npm run test:sim             # native ngspice vs the preview solver
npx playwright install chromium && REQUIRE_NGSPICE=1 npm run test:demo
```
`test:demo` replays steps 1–5 in a real browser, against the offline file and against this server with ngspice. It compares every displayed voltage with an independent nodal solve.

```sh
npm run test:judge                                       # first visit with no runbook: keyboard only, phone widths
npm run server &  MODE=server BASE=http://127.0.0.1:8787/ npm run test:hosted   # a judge on the running server
```
`test:judge` starts at the landing page and does the whole flow with the keyboard only, at 390 px and on desktop. It also checks that the node labels don't cover any part at phone widths. `test:hosted` drives a running server (or, with `MODE=static`, a static host) at desktop and phone size. It checks the mode line and engine agreement.

## Check the Kiro hooks without Kiro
```sh
npm run check:kiro                                    # static: every hook and MCP command refers to files that ship
NGSPICE_BIN=$(which ngspice) REQUIRE_NGSPICE=1 npm run check:kiro -- --run --report kiro-check
```
With `--run`, each command hook is executed as Kiro would execute it, the MCP server is started for a handshake, and a report is written. This does not run Kiro itself.

## What's here
| Path | What |
|---|---|
| `prototype/src`, `prototype/build.mjs`, `prototype/fonts` | React UI built into one offline HTML file; fonts under SIL OFL 1.1 |
| `core/` | Circuit model, validator, SPICE netlist emitter, preview MNA solver, matcher, grader, and their tests |
| `sim/` | Native ngspice runner and engine comparison, with tests |
| `recognition/server`, `recognition/src` | The server: static app, `/api/simulate` (ngspice), and the vision adapter, which is off without a key |
| `.kiro/` | Steering, specs, hooks and MCP config. Kiro wrote the `benchmark-harness` spec and its Task 0 code (spec mode, 16 Nov), the bridge regression tests (29 Nov) and the `progress-stepper` logic, tests and spec (1 Dec, with the repo's `secret-scan` and `evidence-log-on-stop` hooks running); records in `docs/kiro-evidence/`. The other steering files and specs are Claude-authored. The hooks run commands that ship here: core and native-SPICE tests, the UI build plus the Wheatstone demo, and a secret scan. The frozen-kit guard and the `spectral-bench` MCP server need the private benchmark kit, so they're **optional and off by default**; see `.kiro/README.md`. |
| `scripts/` | `check-kiro-config.mjs` (`npm run check:kiro`), `check-secrets.mjs`, and `frozen-kit-check.mjs` (optional, needs the private kit) |
| `tools/spectral-bench-mcp/server.mjs` | The MCP server referenced by `.kiro/settings/mcp.json` (no benchmark data) |
| `RELEASE_MANIFEST.txt` | SHA-256 of every file and the source commit |
