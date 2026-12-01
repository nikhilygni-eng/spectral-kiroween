<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# Requirements: answer grading safety

1. THE SYSTEM SHALL decide verdicts only in `gradeAnswer`.
2. IF any of: validation error, unacknowledged warning, unconfirmed reading, ambiguous junction, unsupported part, unacknowledged recognition doubt, unproven graph match, disallowed engine, failed simulation, unavailable measurement, or step-halving disagreement THEN THE SYSTEM SHALL withhold the verdict and list every reason.
3. WHEN withholding THE SYSTEM SHALL NOT reveal the reference value.
4. THE SYSTEM SHALL parse answers with human SI prefixes (m = milli, M = mega) and reject unit mismatches.
5. EVERY verdict message SHALL name the engine that produced the reference.
6. (V6) IF a cross-check for the current inputs reports disagreement, or native ngspice failed where the preview succeeded, THEN THE SYSTEM SHALL withhold with ENGINE_DISAGREEMENT, whether or not agreement is required.
7. (V6) THE SYSTEM SHALL bind each cross-check to `simulationKey(circuit, analysis)`; a check for other inputs SHALL NOT permit or block a verdict.
8. (V6) WHERE agreement is required (ngspice reachable) THE SYSTEM SHALL withhold with ENGINE_CHECK_MISSING or ENGINE_CHECK_STALE when no current agreeing check exists.
9. (V6) WHEN the circuit changes THE SYSTEM SHALL hide any verdict computed for the old inputs and drop any cross-check result that arrives for them.
