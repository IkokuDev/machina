"use client";

/**
 * MobilisationStepper — five-stage order progress indicator.
 *
 * Stages: Machine → Operator → Inspection → Delivery → Final price.
 *
 * States are derived from the existing order-builder and booking state. This
 * component does NOT invent a new state machine — it is purely presentational.
 * Navigation validation (which steps can be jumped to) is controlled by the
 * parent via the `canNavigate` callback and `onNavigate` prop.
 */

export type StepState = "completed" | "current" | "upcoming" | "blocked" | "missing" | "error";

export interface MobilisationStep {
  n: number;
  short: string;
  title: string;
  state: StepState;
}

interface MobilisationStepperProps {
  steps: MobilisationStep[];
  /** Called when the user clicks a step. The parent decides whether to allow it. */
  onNavigate: (step: number) => void;
  /** When true, all navigation is disabled (e.g. during an API call). */
  busy?: boolean;
  /** Accessible label for the stepper container. */
  ariaLabel?: string;
}

const STATE_ICON: Record<StepState, string> = {
  completed: "✓",
  current: "●",
  upcoming: "",
  blocked: "⊘",
  missing: "!",
  error: "⚠",
};

const STATE_LABEL: Record<StepState, string> = {
  completed: "Completed",
  current: "Current step",
  upcoming: "Upcoming",
  blocked: "Blocked",
  missing: "Missing information",
  error: "Action required",
};

export function MobilisationStepper({
  steps,
  onNavigate,
  busy = false,
  ariaLabel = "Order steps",
}: MobilisationStepperProps) {
  return (
    <nav className="stepper" aria-label={ariaLabel}>
      {steps.map((s) => {
        const isClickable = !busy && (s.state === "completed" || s.state === "current" || s.state === "upcoming");
        const classNames = [
          "step-chip",
          s.state === "current" ? "active" : "",
          s.state === "completed" ? "done" : "",
          s.state === "blocked" ? "step-blocked" : "",
          s.state === "missing" ? "step-missing" : "",
          s.state === "error" ? "step-error" : "",
        ]
          .filter(Boolean)
          .join(" ");

        return (
          <button
            key={s.n}
            type="button"
            className={classNames}
            onClick={() => isClickable && onNavigate(s.n)}
            disabled={!isClickable}
            aria-current={s.state === "current" ? "step" : undefined}
            aria-label={`${s.n}. ${s.title} — ${STATE_LABEL[s.state]}`}
            title={`${s.title} (${STATE_LABEL[s.state]})`}
          >
            <span className="n" aria-hidden>
              {s.state === "completed" ? STATE_ICON.completed : s.state === "error" ? STATE_ICON.error : s.state === "missing" ? STATE_ICON.missing : s.state === "blocked" ? STATE_ICON.blocked : s.n}
            </span>
            <span>{s.short}</span>
            <span className="sr-only">{STATE_LABEL[s.state]}</span>
          </button>
        );
      })}
    </nav>
  );
}
