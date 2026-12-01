"""Append-only test-run registry at runs/test_ledger.json (req 4.1, 4.2).

Key functions (to be implemented in Task 8):
  read_ledger(ledger_path) -> list[LedgerEntry]
  append_ledger(ledger_path, entry) -> None
  has_test_run(ledger_path, config_hash) -> bool

Write protocol: write to <path>.tmp then os.replace() (atomic).
File locking via fcntl.flock (stdlib, Linux) — no third-party package.
Tracked in git; must never contain API secrets or photo bytes (req 4.1).
"""
