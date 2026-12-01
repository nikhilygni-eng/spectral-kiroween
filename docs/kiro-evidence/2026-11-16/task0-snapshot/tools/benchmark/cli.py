"""Command-line entry point for the Spectral benchmark harness.

Sub-commands
------------
selfcheck   Verify the frozen benchmark kit against ngspice (req 1).
bench       Run recognition + simulation + grading + scoring (req 3, 4, 5, 6).

Usage (after package installation or with PYTHONPATH=tools):
    python -m benchmark.cli selfcheck
    python -m benchmark.cli bench --split dev --model gemini-3.6-flash
"""
