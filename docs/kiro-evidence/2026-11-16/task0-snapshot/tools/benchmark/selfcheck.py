"""Selfcheck: verifies the frozen benchmark kit is internally consistent.

Copies benchmark/ to a temporary directory, runs validate_ngspice.py there
(so the original kit is never touched), and asserts that all 42 reference
answer-key values match ngspice within 0.1 %.

The original benchmark/ tree is snapshot-hashed (SHA-256 per file) before the
copy and re-hashed after the subprocess returns.  Any difference in the
original tree is a hard error (req 1.1, 1.2, 1.3, 1.4).

bench refuses to start until a passing selfcheck exists for the current
answer-key SHA-256 (req 1.4).
"""
