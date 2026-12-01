"""Load, validate and fingerprint provider configuration files.

Config files live in tools/benchmark/configs/*.json.
Each run snapshots the resolved config to runs/<run_id>/config.snapshot.json
and records its SHA-256 in the test ledger (req 4.1, 3.2, 3.7).
"""
