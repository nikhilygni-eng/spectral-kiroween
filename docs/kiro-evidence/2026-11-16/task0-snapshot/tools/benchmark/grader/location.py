"""Box-containment check for the answer-location metric (req 5.5).

Key function (to be implemented in Task 6):
  is_located(predicted_box, truth_box) -> bool

True when the centre of truth_box falls strictly inside predicted_box.
Coordinates are normalised [0,1] after EXIF rotation (req 3.3, 5.5).
If annotations/answer_boxes.json is missing, the metric is 'Not measured'
in the report — never 0 or PASS (req 5.5).
"""
