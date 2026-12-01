"""Write results.csv and report.md for a completed benchmark run (req 6.1–6.5).

Key functions (to be implemented in Task 11):
  write_results_csv(photo_results, output_path) -> None
  write_report_md(metrics, manifest_thresholds, model_configs,
                  run_meta, output_path) -> None

Thresholds are read from manifest.json and never altered (req 6.4).
Report includes: run metadata, threshold table with Wilson intervals,
confident wrong verdicts, per-photo failures with diffs, dev consistency.
"""
