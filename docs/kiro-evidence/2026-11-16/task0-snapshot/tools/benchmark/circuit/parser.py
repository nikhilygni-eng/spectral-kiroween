"""Recognition schema v2 JSON → Circuit; SI prefix conversion (req 3.4, 5.3).

Key functions (to be implemented in Tasks 2 and 3):
  parse_value(text, element_type) -> float
      Convert a written value with SI prefix to an SI float.
      Prefix table (all element types):
        Meg/meg → 1e6   k/K → 1e3
        m/M     → 1e-3  (milli; ngspice never treats M as mega)
        u/µ     → 1e-6  n   → 1e-9
      Raises AmbiguousPrefixError (subclass of ValueError) for bare 'M' on
      a resistor — the student likely meant mega but ngspice reads milli.

  format_value(value, unit) -> str
      Serialise an SI float back to a human-readable prefix string.
      Always writes 'Meg' for >=1e6 Ω; never bare 'M' (req 5.3).

  validate_schema(raw) -> None
      Validate against recognition_schema.json v2 using jsonschema.

  parse_recognition(raw) -> tuple[Circuit, list[Answer]]
      Validate, convert elements via parse_value, return Circuit + Answers.
"""
