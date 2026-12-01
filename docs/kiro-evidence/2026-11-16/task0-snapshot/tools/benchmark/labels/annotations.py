"""Load hand-labelled answer boxes from annotations/answer_boxes.json (req 5.5).

Schema: { "<photo_id>": [ { "question_id": str, "box": [x0,y0,x1,y1] } ] }
Coordinates normalised [0,1] after EXIF rotation; x0<=x1, y0<=y1.

If the file is missing the answer-location metric is reported as
'Not measured' — never 0 or PASS (req 5.5).

Must never be imported from benchmark.models.* or benchmark.grader.*
(req 2.2).  Called only in the Score phase.
"""
