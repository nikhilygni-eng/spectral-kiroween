"""Ground-truth label loaders (req 2.1, 2.2).

NEVER imported by benchmark.models.* or benchmark.grader.*.
Loaded only by the Score phase (scorer/metrics.py) after all per-photo
provisional verdict files are durable on disk (req 2.4, 5.7).
"""
