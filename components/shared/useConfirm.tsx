"use client";

import { useCallback, useRef, useState, type MouseEvent, type ReactNode } from "react";

import { ConfirmDialog } from "./ConfirmDialog";

type Question = {
  title: string;
  description: string;
  confirmLabel?: string;
  /** "danger" for something that cannot be undone. */
  variant?: "danger" | "default";
};

/**
 * Ask "are you sure?" in the app's own dialog rather than the browser's grey
 * pop-up. `const [ask, dialog] = useConfirm()`; render `{dialog}` once, then
 * `if (!(await ask({ title, description }))) return;`.
 */
export function useConfirm(): [(question: Question) => Promise<boolean>, ReactNode] {
  const [question, setQuestion] = useState<Question | null>(null);
  const answer = useRef<((yes: boolean) => void) | null>(null);

  const ask = useCallback((next: Question) => {
    // A second question while one is open answers the first with "no".
    answer.current?.(false);
    setQuestion(next);
    return new Promise<boolean>((resolve) => {
      answer.current = resolve;
    });
  }, []);

  const close = (yes: boolean) => {
    answer.current?.(yes);
    answer.current = null;
    setQuestion(null);
  };

  const dialog = (
    <ConfirmDialog
      open={question !== null}
      title={question?.title ?? ""}
      description={question?.description ?? ""}
      confirmLabel={question?.confirmLabel}
      variant={question?.variant}
      onConfirm={() => close(true)}
      onCancel={() => close(false)}
    />
  );

  return [ask, dialog];
}

/**
 * For a submit button: hold the form until the person says yes. `when` lets a
 * button ask only in some cases (writing stock off, not receiving it).
 */
export function submitAfterConfirm(
  ask: (question: Question) => Promise<boolean>,
  question: Question,
  when: () => boolean = () => true,
) {
  return (event: MouseEvent<HTMLButtonElement>) => {
    if (!when()) return;
    const button = event.currentTarget;
    event.preventDefault();
    void ask(question).then((yes) => {
      // requestSubmit sends the form as if this button had been pressed, so
      // its own action and the form's validation still apply.
      if (yes) button.form?.requestSubmit(button);
    });
  };
}
