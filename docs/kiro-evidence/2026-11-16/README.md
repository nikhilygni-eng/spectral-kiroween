# Genuine Kiro usage, 16 November 2026 (benchmark harness)

This was imported on 2026-11-29 from the owner's original local harness repository on the laptop
(`~/Projects/spectral`, which has no remote). That repo was never pushed, so until now this repository carried no
Kiro evidence. **Nothing here was re-created**: the files are copied byte for byte, and the summary is generated
from Kiro's own records.

## What Kiro did (Kiro IDE 1.4.178, spec mode)
| Step | Who | Evidence |
|---|---|---|
| Wrote the `benchmark-harness` requirements v1.2 (10 reviewed decisions) | Owner, Claude and ChatGPT, before Kiro | harness commit `723f533`; [kiro-spec-prompt.md](kiro-spec-prompt.md) is the prompt given to Kiro |
| **Generated `design.md` (965 lines) and the 13-group `tasks.md`; revised them for 6 reviewed architecture defects** | **Kiro** (spec session `sess_25ace0d7…`, "Apply 6 spec defect fixes") | harness commit `9b2a250`. Now at [/.kiro/specs/benchmark-harness/](../../../.kiro/specs/benchmark-harness/) |
| **Implemented Task 0:** package skeleton, docstring-only stubs, pytest config, and AST import-isolation tests with synthetic negative controls (6 passing) | **Kiro** (Spec/Supervised chat) | harness commits `909ee19` and `11f9f8c`; bench-harness-py/ (development repository only: its tests contain frozen-benchmark material) |
| Tasks 1–3: selfcheck wrapper, prefix/unit parser with 399 property tests, circuit model and schema converter | **Claude Code**, from the Kiro spec; Kiro paused to avoid concurrent edits | harness commits `d063281`, `1cfe1cf` and `b5a8b20`. The harness log says so explicitly |

- **Session record:** [kiro-session-summary.json](kiro-session-summary.json). It holds 354 events: 88 assistant
  turns and 66 tool calls (execute_bash 22, read_file 21, grep_search 15, validate_spec_format 4, list_directory 4).
  It also records 2 sub-agents and 26 permission prompts the owner answered. Activity ran from 10:11 to 11:08 UTC on
  16 November, bracketing commits `9b2a250` (16:22 IST) and `909ee19` (16:36 IST).
  The SHA-256 of each spec file is listed, so the copies here can be checked against Kiro's output.
- **The owner's contemporaneous log, verbatim:** `KIRO_LOG_harness-repo.md` (development repository only: it pins the private answer-key hash).
- **The harness repo's full history:** [harness-repo-git-log.txt](harness-repo-git-log.txt) and
  [kiro-commits-stat.txt](kiro-commits-stat.txt), with author names only.
- **Kiro install verification** (signed tarball, certificate chain): [install/](install/). The binary certificate
  and signature are omitted; `VERIFICATION.md` records their checks.
- **The steering files Kiro worked under:** [steering/](steering/).

**Not imported:** the frozen benchmark kit and answer key, which live in that repo's `benchmark/`; Kiro's identity
and session files; and the session's message text.
