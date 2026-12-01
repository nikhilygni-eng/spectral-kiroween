"""Vision-model client package (req 2.1, 2.2, 3.1–3.7).

ISOLATION RULE: no module in this package may import anything from
  benchmark.labels          (ground-truth loaders)
  benchmark.circuit.matcher (typed-graph isomorphism)
  benchmark.circuit.netlist (SPICE netlist writer)

This invariant is enforced by tests/test_isolation.py (req 2.2, 2.3).
"""
