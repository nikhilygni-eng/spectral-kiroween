"""Abstract base class and shared dataclasses for all model clients.

Defines ModelClient (ABC), RecognitionRequest, and RecognitionResponse.

ISOLATION RULE: this module must not import benchmark.labels,
benchmark.circuit.matcher, or benchmark.circuit.netlist (req 2.2).
"""
