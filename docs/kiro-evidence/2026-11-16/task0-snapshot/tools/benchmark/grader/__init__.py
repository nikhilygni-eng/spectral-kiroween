"""Verdict rules, answer matching, and box-containment check.

ISOLATION RULE: no module in this package may import benchmark.labels.truth
or benchmark.labels.annotations.  The grader operates solely on model outputs
and simulated values from the predicted circuit.  Truth labels are loaded only
by scorer/metrics.py in the Score phase, after all verdict files are on disk
(req 2.2, 2.4).  Enforced by tests/test_isolation.py.
"""
