"""Fake model client for tests — zero network calls (req 2.3, 7.2).

FakeClient accepts a dict mapping photo_id → pre-baked schema v2 response
and returns it verbatim.  Used in all tests that exercise the pipeline
end-to-end without paid API calls.

ISOLATION RULE: must not import benchmark.labels, benchmark.circuit.matcher,
or benchmark.circuit.netlist (req 2.2).
"""
