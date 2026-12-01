"""Benchmark metrics with 95% Wilson confidence intervals (req 5.8).

Key functions (to be implemented in Task 9):
  wilson_95(successes, n) -> WilsonInterval
  compute_metrics(photo_results, has_annotations, dev_runs=None)
      -> BenchmarkMetrics

Reads labels (answer_key, annotations) only via photo_results entries
that already have verdict_file_path set — never loads label files directly
(req 2.4).
"""
