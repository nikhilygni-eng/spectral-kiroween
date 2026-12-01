"""Verdict rules: Correct / Incorrect / Needs confirmation (req 5.3–5.8).

Implements all 13 rules from grading_edge_cases.md plus req 5.6 clarifications.
Key function (to be implemented in Task 6):
  grade_answer(written_value, written_unit, true_value_si, true_unit,
               quantity, direction_arrow, circuit_ok, confidence,
               confidence_threshold, unitless_volts_ok,
               coarse_rounding_rule_version) -> VerdictResult

Coarse-rounding rule version 'v1' is frozen in config (req 4.1, 5.6).
Uses Decimal arithmetic for significant-figure boundary checks.

The 'true_value_si' passed here is the simulated value from the PREDICTED
circuit — never from the truth answer key (req 2.4).
"""
