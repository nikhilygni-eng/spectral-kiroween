"""Gemini model client using the google-genai SDK (req 3.2, 7.3).

Model: gemini-3.6-flash
Temperature: 1.0 (Google recommendation for Gemini 3 — req 3.2)
Thinking level: fixed in config.

Applies EXIF rotation before sending (req 3.3).
Records model_version_reported, api_version, sdk_version per call (req 3.7).
Raises ProviderSettingRejectedError if the API rejects any configured
setting — never silently drops or changes it (req 3.2).

ISOLATION RULE: must not import benchmark.labels, benchmark.circuit.matcher,
or benchmark.circuit.netlist (req 2.2).
"""
