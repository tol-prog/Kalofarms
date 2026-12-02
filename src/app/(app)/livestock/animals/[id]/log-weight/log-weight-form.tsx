"use client";

/**
 * Minimal weigh-in/feed-logging form for the dashboard's "Weigh & Feed"
 * quick action — weight and feed amount for this one flock, in one save.
 * No Type picker, no unrelated fields; both fields are optional (leave
 * either at blank if not applicable that day).
 */
export function LogWeightForm({ action }: { action: (formData: FormData) => void }) {
  const today = new Date().toISOString().slice(0, 10);

  return (
    <form action={action} className="space-y-4">
      <div>
        <label className="kf-label">Date</label>
        <input type="date" name="date" className="kf-input" defaultValue={today} />
      </div>

      <div>
        <label className="kf-label">Weight (kg)</label>
        <input type="number" step="0.01" name="weight" className="kf-input" autoFocus />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="kf-label">Feed Amount</label>
          <input type="number" step="0.01" name="feedAmount" className="kf-input" />
        </div>
        <div>
          <label className="kf-label">Feed Unit</label>
          <input type="text" name="feedUnit" defaultValue="kg" className="kf-input" />
        </div>
      </div>

      <div>
        <label className="kf-label">Notes (optional)</label>
        <textarea name="notes" className="kf-input" rows={2} />
      </div>

      <button type="submit" className="kf-btn-primary w-full py-2.5">
        Save
      </button>
    </form>
  );
}
