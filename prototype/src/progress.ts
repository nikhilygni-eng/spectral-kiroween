// Progress stepper logic (Kiro-generated). Pure — no React, no DOM imports.
// Exported `computeProgress` is the single source of truth for the header stepper.

import type { Verdict } from "../../core/src/index.ts";

/** Visible state of one step in the header. */
export type StepStatus =
  | "future"   // not reached yet — greyed out
  | "skipped"  // step was bypassed (built-in sample skips Upload + Recognize)
  | "done"     // completed with a checkmark
  | "current"  // the active step, highlighted
  | "checked"; // step 5 when a verdict exists; mark varies by verdict kind

/**
 * What mark to show on the badge of step 5 when status === "checked".
 * - "correct" → ✓
 * - "incorrect" → ✗
 * - "withheld" → !
 * ("close" maps to "incorrect" for the badge — it did not match within the tight tolerance.)
 */
export type CheckMark = "correct" | "incorrect" | "withheld";

export interface StepInfo {
  label: string;
  status: StepStatus;
  /** Defined only on step 5 when status === "checked". */
  mark?: CheckMark;
}

/** All inputs the stepper needs; keeps the pure function free of React imports. */
export interface ProgressInput {
  /** Where the circuit came from. Sample means Upload + Recognize are skipped. */
  source: "sample" | "mock" | "live";
  /** True while the recognizer is running. */
  recognizing: boolean;
  /** True when there are validation errors, unconfirmed parts, or unresolved junctions. */
  needsCorrection: boolean;
  /** The active verdict (null when hidden because the circuit was edited). */
  verdict: Verdict | null;
}

const LABELS = ["Upload", "Recognize", "Correct", "Simulate", "Check"] as const;

/**
 * Compute the display state of all five steps.
 *
 * Rules:
 * - For a built-in sample, steps 1–2 are "skipped" (not "done").
 * - While the recognizer runs, step 2 is "current".
 * - After recognition, step 3 is "current" when errors/flags remain; step 4 otherwise.
 * - When a verdict exists (regardless of kind), step 5 is "checked".
 * - After a check that is then cleared by an edit, follow the normal 3/4 rule.
 * - Steps before "current" that are not "skipped" are "done".
 */
export function computeProgress(input: ProgressInput): StepInfo[] {
  const { source, recognizing, needsCorrection, verdict } = input;
  const isSample = source === "sample";

  // Determine the 1-based current step index.
  let current: number;
  if (recognizing) {
    current = 2;
  } else if (verdict !== null) {
    current = 5;
  } else if (needsCorrection) {
    current = 3;
  } else {
    current = 4;
  }

  // Determine the mark for step 5 when it is "checked".
  let mark: CheckMark | undefined;
  if (verdict !== null) {
    if (verdict.kind === "correct") mark = "correct";
    else if (verdict.kind === "withheld" || verdict.kind === "invalid_input") mark = "withheld";
    else mark = "incorrect"; // "incorrect" | "close" both show ✗
  }

  return LABELS.map((label, i): StepInfo => {
    const stepNum = i + 1; // 1-based

    // Step 5 when a verdict is present
    if (stepNum === 5 && verdict !== null) {
      return { label, status: "checked", mark };
    }

    // Current step
    if (stepNum === current) {
      return { label, status: "current" };
    }

    // Steps before current
    if (stepNum < current) {
      // Steps 1–2 are skipped for built-in samples
      if (isSample && stepNum <= 2) {
        return { label, status: "skipped" };
      }
      return { label, status: "done" };
    }

    // Steps after current
    return { label, status: "future" };
  });
}
