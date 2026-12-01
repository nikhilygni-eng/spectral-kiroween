"""Generate a fresh, deterministic SPICE netlist from a Circuit (req 5.6).

Key function (to be implemented in Task 5):
  to_netlist(circuit, analysis, questions=None, tran_step, tran_stop) -> str

Rules:
- Megaohm formatted as 'Meg' (never bare 'M') — req 5.3, steering tech.md.
- DC:        .control / op / print all / .endc
- Transient: .control / tran <step> <stop> / .meas … / print all / .endc
- Never references or copies the frozen truth netlists.
- Elements sorted by name for determinism.

ISOLATION NOTE: this module IS in circuit/ and may be imported by
the Score/simulate phase but must NOT be imported by benchmark.models.*
(enforced by test_isolation.py, req 2.2).
"""
