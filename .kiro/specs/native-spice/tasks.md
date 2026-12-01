<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# Tasks: native SPICE backend

- [x] 1. Runner with timeout, output cap, temp dir, control-block stripping (Claude, commit 1c98e3a)
- [x] 2. Failure classification incl. regression for "no such vector" masking (Claude, 1c98e3a)
- [x] 3. wrdata parser for both formats (Claude, 1c98e3a)
- [x] 4. Engine comparison + 150-network property test (Claude, 1c98e3a)
- [x] 5. /api/simulate endpoint (Claude, 2c8dafc)
- [x] 6. Sim suite on ngspice 42 (Ubuntu CI) and 39 (Debian container) with REQUIRE_NGSPICE=1 (Claude, CI run 45676442804)
- [ ] 7. Cross-check all 15 frozen reference netlists (blocked on the kit; see benchmark-evaluation)
