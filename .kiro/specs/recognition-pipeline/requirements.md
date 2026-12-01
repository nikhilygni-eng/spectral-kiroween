<!-- CLAUDE-AUTHORED DRAFT (Anthropic Claude, 2026-11-25). Not generated or executed by Kiro. Record any Kiro edits in KIRO_LOG.md. -->
# Requirements: recognition pipeline

1. WHEN a photo is uploaded with the live provider THE SYSTEM SHALL send it only to the Spectral server, which holds the vision key.
2. THE SYSTEM SHALL strip all image metadata and auto-orient before the image leaves the server.
3. THE SYSTEM SHALL reject uploads over 12 MB, over 40 MP, or not JPEG/PNG/WebP/GIF/HEIF by magic bytes.
4. WHEN the model returns no tool call, a truncated or a refused response THE SYSTEM SHALL return a structured error, never an empty circuit.
5. WHEN the model output fails schema validation THE SYSTEM SHALL return SCHEMA_INVALID with JSON paths and SHALL NOT repair it.
6. WHERE two reads are enabled THE SYSTEM SHALL turn every disagreement into a doubt or alternative and SHALL NOT add parts seen only by the second read.
7. WHEN a newer upload starts THE SYSTEM SHALL abort the older request and SHALL ignore its late result.
