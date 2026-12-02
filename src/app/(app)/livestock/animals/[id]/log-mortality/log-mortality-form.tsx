"use client";

import { StepperInput } from "@/components/ui/stepper-input";

/**
 * Minimal mortality-logging form for the dashboard's "Mortality" quick
 * action — just the deceased count for this one flock. No Type picker, no
 * unrelated fields. The rarer "New Set Count (override)" correction stays
 * on the full Record Activity form on the animal's own page, not here.
 */
export function LogMortalityForm({ action }: { action: (formData: FormData) => void }) {
  const today = new Date().toISOString().slice(0, 10);

  return (
    <form action={action} className="space-y-4">
      <div>
        <label className="kf-label">Date</label>
        <input type="date" name="date" className="kf-input" defaultValue={today} />
      </div>

      <StepperInput name="deceasedCount" label="Deceased Count" defaultValue={0} />

      <div>
        <label className="kf-label">Notes (optional)</label>
        <textarea name="notes" className="kf-input" rows={2} />
      </div>

      <button type="submit" className="kf-btn-primary w-full py-2.5">
        Save Mortality
      </button>
    </form>
  );
}
