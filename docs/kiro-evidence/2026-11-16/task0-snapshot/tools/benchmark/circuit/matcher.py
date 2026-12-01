"""Typed-graph isomorphism and minimum-edit-count search (req 5.1, 5.2).

Key functions (to be implemented in Task 4):
  build_graph(circuit) -> nx.MultiGraph
      One node per circuit node (is_ground attribute); one edge per element
      (element_type, polarity, value, name attributes).
      Uses nx.MultiGraph to support parallel elements (e.g. two resistors
      between the same pair of nodes).

  typed_match(predicted, truth) -> dict[str, str] | None
      networkx VF2 via MultiGraphMatcher.  Ground must map to ground.
      Returns node mapping or None.  Called in the Score phase only.

  edit_count(predicted, truth, timeout_s=5.0) -> EditCountResult
      Exact minimum-edit search over all node bijections (ground fixed).
      Runs in an isolated multiprocessing.Process; terminates after
      timeout_s seconds via join/terminate/kill (req 5.2).
      Returns EditCountResult(count=None, timed_out=True) on timeout.

ISOLATION NOTE: this module must NOT be imported by benchmark.models.*
(enforced by test_isolation.py, req 2.2).
"""
