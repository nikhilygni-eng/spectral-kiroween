<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# Design: native SPICE backend

`sim/src/ngspice.ts` → `simulateNative(circuit, analysis)` and `runNetlistText(text, vectors)`; `sim/src/compare.ts` → `compareEngines`.
Netlist from `core/netlist.ts`; injected control block: `set filetype=ascii; set wr_singlescale; set wr_vecnames; run; wrdata out.txt <vectors>; quit`.
Vectors are whitelisted (`v(name)` / `i(name)`); names are lower-cased for SPICE and mapped back; case collisions refused.
Server: `/api/simulate` (shape checks, 200 parts, 200 k points, rate limit, concurrency 2).
CI installs Ubuntu's ngspice and sets REQUIRE_NGSPICE=1 so engine tests cannot silently skip.
