<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# Requirements: native SPICE backend

## R1 Run ngspice safely
1. WHEN a validated circuit is simulated natively THE SYSTEM SHALL run ngspice in batch mode in a fresh temporary directory and delete it afterwards.
2. IF ngspice runs longer than the timeout (default 10 s) THEN THE SYSTEM SHALL kill it and return TIMEOUT.
3. IF ngspice output exceeds 4 MB THEN THE SYSTEM SHALL kill it and return OUTPUT_TOO_LARGE.
4. THE SYSTEM SHALL remove any `.control … .endc` block from input netlists before running them.
5. IF the circuit fails validation THEN THE SYSTEM SHALL return INVALID_CIRCUIT without starting ngspice.
## R2 Classify failures (ngspice exits 0 on many failures)
1. WHEN the log shows a failed analysis THE SYSTEM SHALL return SINGULAR if a singular matrix was reported, else CONVERGENCE, even if later lines report missing vectors.
2. WHEN the log shows an unknown device/subcircuit or syntax error THE SYSTEM SHALL return NETLIST_ERROR.
3. IF ngspice can't be started THEN THE SYSTEM SHALL return NOT_INSTALLED.
## R3 Results and comparison
1. THE SYSTEM SHALL parse both ngspice-26 (pairs, `.data` suffix) and newer (header, single scale) wrdata formats.
2. THE SYSTEM SHALL report node voltages and V/L branch currents with SPICE signs, plus the ngspice version.
3. WHEN comparing engines THE SYSTEM SHALL require ≤ 1e-6 relative difference for op and ≤ 1 % of signal scale for transient.
