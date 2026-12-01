"""Map recognised answer objects to truth question entries (req 5.4).

CALLED ONLY IN THE SCORE PHASE — after all per-photo verdict files are
durable on disk.  Must not be called from grader/rules.py or from the
simulate-and-grade pipeline (req 2.4).

Key function (to be implemented in Task 6):
  match_answers(model_answers, questions, node_mapping) -> list[MatchedAnswer]

Matching order (req 5.4):
  1. Written label matches quantity string directly (e.g. V(B) == V(B)).
  2. Apply node_mapping (from typed match in Score phase) to translate
     model node names to truth node names, then match.
  3. Neither resolves → answer counted as 'not read'.
"""
