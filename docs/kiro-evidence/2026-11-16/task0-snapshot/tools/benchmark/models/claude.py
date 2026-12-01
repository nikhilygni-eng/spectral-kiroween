"""Claude model client using the anthropic SDK (req 3.2, 7.4).

Model: claude-sonnet-4-6
Temperature: 0 (after API version confirmation — req 3.2).
Thinking: off.

Applies EXIF rotation before sending (req 3.3).
Records model_version_reported, api_version, sdk_version per call (req 3.7).
Raises ProviderSettingRejectedError if the API rejects any configured
setting (req 3.2).

ISOLATION RULE: must not import benchmark.labels, benchmark.circuit.matcher,
or benchmark.circuit.netlist (req 2.2).
"""
