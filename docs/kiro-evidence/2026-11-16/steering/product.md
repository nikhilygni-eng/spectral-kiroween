---
inclusion: always
---

# Spectral: product rules

Spectral checks a student's handwritten answers to a circuit problem against a simulation of the circuit they drew. "AI reads, SPICE decides."

- The vision model only transcribes the page: parts, values, connections, arrows, answers, boxes. It never solves, judges or explains maths.
- Numbers come from the simulator (ngspice) on the circuit the student confirmed.
- Three verdicts only: Correct, Incorrect, Needs confirmation. When a trustworthy verdict can't be established, the verdict is Needs confirmation.
- Never show Correct or Incorrect before the student confirms the circuit. Any edit to the circuit clears confirmation.
- Verdicts are shown on the student's own photo, at the answer's location, and in a text list for accessibility. Never rely on colour alone.
- v1 supports resistors, capacitors, DC and step/square voltage sources, ground; DC operating point and transient. Say so plainly when something unsupported is found.
- Privacy: photos are sent to the named vision provider for reading and are not stored by Spectral.
- Never claim to be the first or only tool to simulate a photo of a circuit.
