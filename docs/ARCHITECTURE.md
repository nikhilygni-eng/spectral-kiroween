# Spectral architecture (V6)

**At submission (1 Dec 2026):** see [architecture.png](architecture.png) (source: `architecture.html`; the PNG is rendered from it with Playwright in the development repository). The diagram below is the V6 detail.

*Claude wrote this from the code at V6. Labels: **[tested]** means covered by automated tests that pass in CI; **[mock]** means it runs on fixed fake data; **[untested]** means it's built but has never run for real.*

```mermaid
flowchart LR
  subgraph Phone["Browser (single HTML file, works offline)"]
    UP[Photo / sample] --> AD[Recognition adapter<br/>validate · flag · alternatives]
    AD --> CQ[Correction queue<br/>one-tap fixes, parts editor]
    CQ --> PV[Preview MNA solver<br/>TypeScript, in-browser]
    PV --> GP[Ghost probes + waveforms]
    PV --> GR{gradeAnswer<br/>the only verdict}
  end
  subgraph Server["Spectral server (Node, localhost by default)"]
    AUTH[Passcode session<br/>HttpOnly, 12 h] --> REC[/api/recognize/]
    AUTH --> SIM[/api/simulate/]
    REC --> PRE[sharp: strip metadata,<br/>orient, resize] --> VIS[Claude vision<br/>strict tool schema]
    SIM --> NG[native ngspice<br/>temp dir · timeout · output cap]
    NG --> CMP[compare engines<br/>op 1e-6 · tran 1 %]
  end
  AD -- "photo (live mode)" --> AUTH
  CQ -- "circuit + analysis" --> AUTH
  CMP -- "agree / disagree / failed<br/>+ simulationKey" --> GR
```

## The two hearts: why there are two simulators
- **Preview MNA** (`core/src/solver.ts`, about 300 lines of TypeScript) runs in the browser on every edit in milliseconds, so probes and waveforms are live. **[tested]**: 110 core tests, including physics properties over hundreds of random circuits.
- **ngspice** (the Berkeley SPICE lineage, C, native on the server) is the reference engine. **[tested]** on versions 26, 39 and 42.
- **The grader trusts neither engine alone.** When ngspice is reachable, *Check* runs both:
  - If they agree, the verdict says so ("Cross-checked: ngspice 42 agrees").
  - If they disagree, or ngspice fails where the preview didn't, the verdict is withheld with `ENGINE_DISAGREEMENT`, and a banner explains why. **[tested]**: unit tests plus a browser test that skews real ngspice's output by 10 %.
- **Stale-result protection.** Every cross-check carries `simulationKey(circuit, analysis)`, a hash of everything that affects the result. A result for other inputs can't permit or block a grade. A cross-check still running when the user edits is discarded, and an old verdict disappears the moment the circuit changes. **[tested]**

## Verdict safety (`core/src/grade.ts`)
Any of the following means "Not judging yet", with every reason listed and no reference value revealed:
- an invalid circuit
- an unacknowledged warning
- an unconfirmed reading
- an ambiguous junction
- an unsupported part
- an unacknowledged recognition doubt
- an unproven graph match
- a disallowed engine
- a failed simulation
- an unavailable measurement
- a step-halving disagreement
- an engine disagreement, or a stale or missing cross-check

**[tested]**: properties over 217 doubt combinations and 300 random disagreeing circuits.

## Recognition (`recognition/`)
- The browser sends the photo **only to the Spectral server**, which holds the key. The server strips metadata, calls Claude vision with a strict tool schema, validates the output (never repairs it) and, optionally, runs two reads whose disagreements become doubts.
- **[tested against a local fake of the vision API]**: 124 recognition tests and 25 browser checks.
- **Live recognition: [untested]**, because no API key was ever available in development. The UI's "Mock:" providers are labelled as mocks.

## Security
- **Paid and CPU endpoints:** both need a passcode session when one is configured. Without a passcode, a key-holding server bound to anything but localhost refuses to start.
- **Limits:** rate and concurrency caps (simulate: 2 at a time; recognize: 3); daily cost cap; upload limits (12 MB, 40 MP, magic bytes); netlist limits (200 parts, 200 k points).
- **Netlists:** the validator allows only `[A-Za-z0-9_]{1,64}` names and exact numeric waveform fields. V6 fixed a gap where string-valued waveform fields passed validation. `.control` blocks are stripped.
- **App page:** a hash-based CSP (no `unsafe-inline` for scripts), `frame-ancestors 'none'`, nosniff, no-referrer.
- **Container:** non-root, read-only root filesystem, all capabilities dropped, no-new-privileges, memory and PID limits, published on 127.0.0.1 only. All of this is verified by the CI `compose` job.

## Benchmarks: two separate questions, never mixed
| Question | Kit | Status |
|---|---|---|
| Does the simulator compute the right numbers? | frozen 15-netlist kit v1.1.1 (answer keys never edited) | interface ready (`bench-integration/`). **The kit isn't available in the cloud**, so no result yet |
| Does recognition read real photos correctly? | 30 real photos, ≤ 2 taps | harness ready. **No photos and no key yet**, so no accuracy figure |

## Repository map
`core/` (pure TS engine) · `sim/` (ngspice runner, engine comparison) · `recognition/` (adapter, server, bench) · `bench-integration/` (frozen kit) · `prototype/` (UI and browser tests) · `tools/spectral-bench-mcp/` (read-only MCP for Kiro) · `.kiro/` (Claude drafts) · `deploy/` · `.github/workflows/ci.yml` (5 jobs)
