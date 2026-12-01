<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# Requirements: deployment and access control

1. THE SYSTEM SHALL keep API keys in server environment variables only.
2. WHERE the server is reachable beyond localhost and a vision key is set THE SYSTEM SHALL require a passcode (≥ 8 chars) or refuse to start.
3. WHEN a passcode is correct THE SYSTEM SHALL issue a signed 12 h session (HttpOnly, SameSite=Strict, Secure behind HTTPS).
4. THE SYSTEM SHALL rate-limit passcode attempts (5, then 1 per 3 min).
5. THE SYSTEM SHALL enforce a daily cap on paid vision calls.
6. THE SYSTEM SHALL keep samples, mocks, editing, preview simulation and grading working offline.
