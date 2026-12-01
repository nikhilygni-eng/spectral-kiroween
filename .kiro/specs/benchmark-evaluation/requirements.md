<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# Requirements: benchmark evaluation

## Frozen 15-netlist kit (v1.1.1)
1. THE SYSTEM SHALL verify SHA256SUMS.json before reading any kit file for evaluation and abort on any mismatch.
2. THE SYSTEM SHALL never write inside the kit and never alter expected answers or tolerances.
3. THE SYSTEM SHALL report, per engine, match / discrepancy / unsupported / failed separately.
## 30-photo recognition kit
4. THE SYSTEM SHALL refuse entries not declared real photographs with capture details, and any checksum mismatch.
5. THE SYSTEM SHALL require exactly 30 photos; otherwise the report is PARTIAL and can never meet the target.
6. THE SYSTEM SHALL compute "correct within 2 taps" with the UI's real tap policy, counting failures as misses (denominator 30).
