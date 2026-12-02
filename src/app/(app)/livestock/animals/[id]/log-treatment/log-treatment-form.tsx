"use client";

/**
 * Minimal treatment-logging form for the dashboard's "Treatment" quick
 * action — just the treatment/vaccine name and withdrawal date for this
 * one flock. No Type picker, no unrelated fields.
 */
export function LogTreatmentForm({ action }: { action: (formData: FormData) => void }) {
  const today = new Date().toISOString().slice(0, 10);

  return (
    <form action={action} className="space-y-4">
      <div>
        <label className="kf-label">Date</label>
        <input type="date" name="date" className="kf-input" defaultValue={today} />
      </div>

      <div>
        <label className="kf-label">Treatment / Vaccine Name</label>
        <input
          type="text"
          name="treatmentName"
          className="kf-input"
          placeholder="e.g. Newcastle vaccine"
          autoFocus
        />
      </div>

      <div>
        <label className="kf-label">Withdrawal Period Ends</label>
        <input type="date" name="withdrawalUntil" className="kf-input" />
      </div>

      <div>
        <label className="kf-label">Notes (optional)</label>
        <textarea name="notes" className="kf-input" rows={2} />
      </div>

      <button type="submit" className="kf-btn-primary w-full py-2.5">
        Save Treatment
      </button>
    </form>
  );
}
