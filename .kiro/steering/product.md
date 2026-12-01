---
inclusion: always
---
<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# Product: Spectral

Spectral turns a photo of a hand-drawn circuit into a confirmed schematic, simulates it with SPICE, and checks a student's numeric answer **only when it can be sure**.

## Users
Electronics students checking homework (mostly on phones); TAs wanting a fast, honest second opinion.

## The flow that must always work
Upload or sample → recognise → confirm/correct (≤ 2 taps target) → simulate (preview instantly, native ngspice when available) → probe and inspect → check answer.

## Non-negotiables
1. **No unsupported verdicts.** `core/src/grade.ts` is the only place a verdict is decided; any doubt (invalid circuit, unconfirmed reading, ambiguous junction, unsupported part, unacknowledged warning or recognition doubt, failed or non-converged simulation, unproven match, disallowed engine, **engine disagreement or a stale/missing cross-check when ngspice is reachable**) means "not judging yet" with every reason listed.
2. **Recognition is a proposal.** Never repair or invent model output; validate, flag, ask.
3. **Every number names its engine** (preview MNA or ngspice, with version).
4. **No invented results.** Accuracy comes only from a non-PARTIAL run of the frozen 30-photo kit; simulation correctness only from runs against the frozen 15-netlist kit.
5. **Mobile first and accessible**: 44 px touch targets, keyboard-operable canvas, reduced motion honoured.
