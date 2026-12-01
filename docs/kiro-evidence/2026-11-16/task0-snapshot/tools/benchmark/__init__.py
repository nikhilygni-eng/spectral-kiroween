"""Spectral benchmark harness — top-level package.

Measures whether vision models can read phone photos of hand-drawn circuits
and handwritten answers correctly and safely.  Produces the go/no-go evidence
for the Spectral project.

Code layout:
  cli.py        — entry point (selfcheck / bench sub-commands)
  selfcheck.py  — benchmark kit integrity check
  config/       — provider config loading and fingerprinting
  models/       — vision-model clients (NO import of labels or circuit internals)
  labels/       — ground-truth loaders (never imported by models/)
  circuit/      — circuit model, parser, netlist writer, matcher, ngspice wrapper
  grader/       — verdict rules, answer matching, box containment
  scorer/       — metrics computation and test-run ledger
  report/       — results.csv and report.md writers
"""
