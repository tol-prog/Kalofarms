"use client";

import { DuplicateWarning, useDuplicateAction } from "@/components/ui/duplicate-warning";
import type { DuplicateState } from "@/lib/duplicate-check";

/**
 * Minimal milk-logging form for the dashboard's "Log Milk" quick action —
 * deliberately NOT the generic Record Activity form. There's no Type
 * picker (always a harvest), no egg fields (the animal is fixed to one
 * cow), just Date + Yield Amount/Unit + an optional note.
 */
export function LogMilkForm({
  action,
}: {
  action: (prev: DuplicateState, formData: FormData) => Promise<DuplicateState>;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const { state, pending, onSubmit } = useDuplicateAction(action);

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div>
        <label className="kf-label">Date</label>
        <input type="date" name="date" className="kf-input" defaultValue={today} />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="kf-label">Yield Amount</label>
          <input type="number" step="any" name="yieldAmount" className="kf-input" autoFocus />
        </div>
        <div>
          <label className="kf-label">Yield Unit</label>
          <input type="text" name="yieldUnit" defaultValue="liters" className="kf-input" />
        </div>
      </div>

      <div>
        <label className="kf-label">Notes (optional)</label>
        <textarea name="notes" className="kf-input" rows={2} />
      </div>

      <DuplicateWarning message={state?.duplicate} pending={pending} />

      <button type="submit" className="kf-btn-primary w-full py-2.5" disabled={pending}>
        Save Milk
      </button>
    </form>
  );
}
