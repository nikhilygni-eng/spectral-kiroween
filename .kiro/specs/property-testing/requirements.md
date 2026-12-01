<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# Requirements: property-based testing

1. THE SYSTEM SHALL generate random circuits from a seeded PRNG and print the seed on failure.
2. THE SYSTEM SHALL check physical laws on every generated circuit: KCL, Tellegen, passivity, linearity, maximum principle, relabelling invariance.
3. THE SYSTEM SHALL check engine agreement: preview vs native ngspice on random networks (op ≤ 1e-6).
4. THE SYSTEM SHALL check matcher invariants: scramble → match (verified); one value changed → exactly one VALUE_MISMATCH; split node / degree-preserving rewiring → never a match.
5. THE SYSTEM SHALL check grading safety: no verdict for any combination of doubt flags.
6. WHEN a property fails THE SYSTEM SHALL add the failing seed as a named regression test before the fix.
