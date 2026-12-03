"use client";

import { TriangleAlert } from "lucide-react";
import { useActionState, startTransition, type FormEvent } from "react";
import type { DuplicateState } from "@/lib/duplicate-check";

/**
 * Wraps a duplicate-aware server action. We dispatch it from onSubmit instead
 * of <form action>, because React resets uncontrolled fields after a form
 * action finishes, which would wipe the user's figures when the warning
 * appears and make "Save anyway" submit an empty form.
 */
export function useDuplicateAction(
  action: (prev: DuplicateState, formData: FormData) => Promise<DuplicateState>,
) {
  const [state, formAction, pending] = useActionState(action, null as DuplicateState);
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
    const fd = new FormData(e.currentTarget, submitter);
    startTransition(() => formAction(fd));
  }
  return { state, pending, onSubmit };
}

/**
 * Soft duplicate warning. Render inside a <form> whose action returns
 * `{ duplicate: string }`. "Save anyway" submits the same form again with
 * confirmDuplicate=1, which the server action treats as an override.
 */
export function DuplicateWarning({
  message,
  pending,
  title = "Possible duplicate",
}: {
  message: string | null | undefined;
  pending?: boolean;
  title?: string;
}) {
  if (!message) return null;
  return (
    <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      <div className="flex items-start gap-2">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="space-y-2">
          <p className="font-medium">{title}</p>
          <p>{message}</p>
          <p className="text-xs">
            If this is correct, tap Save anyway. Otherwise change the figures.
          </p>
          <button
            type="submit"
            name="confirmDuplicate"
            value="1"
            disabled={pending}
            className="kf-btn-secondary px-3 py-1.5 text-sm"
          >
            Save anyway
          </button>
        </div>
      </div>
    </div>
  );
}
