"""Subprocess wrapper for ngspice batch mode (req 1.1, 5.6).

Key function (to be implemented in Task 5):
  run_ngspice(netlist_path, ngspice_exe='ngspice', timeout_s=60.0)
      -> dict[str, float]

Calls ngspice -b <netlist_path>, captures stdout+stderr, parses every
'name = number' line using the same regex as validate_ngspice.py.
Raises NgspiceError on non-zero exit, timeout, or missing executable.
"""
