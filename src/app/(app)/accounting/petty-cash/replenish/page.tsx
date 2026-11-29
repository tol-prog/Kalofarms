import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { createPettyCashReplenishment } from "@/lib/actions/accounting-actions";

export default function PettyCashReplenishPage() {
  return (
    <div>
      <PageHeader title="Replenish Petty Cash" description="Record cash sent to the farm manager" />
      <form action={createPettyCashReplenishment} className="kf-card p-6 max-w-lg space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="kf-label">Amount (ETB)</label>
            <input type="number" step="0.01" min="0" name="amount" required autoFocus inputMode="decimal" className="kf-input" />
          </div>
          <div>
            <label className="kf-label">Date</label>
            <input type="date" name="date" required className="kf-input" defaultValue={new Date().toISOString().slice(0, 10)} />
          </div>
        </div>

        <div>
          <label className="kf-label">Note (optional)</label>
          <input name="description" className="kf-input" placeholder="e.g. Cash sent for this week" />
        </div>

        <div className="flex items-center justify-between pt-1">
          <Link href="/accounting/petty-cash" className="kf-btn-ghost">
            Cancel
          </Link>
          <button type="submit" className="kf-btn-primary">
            Save Replenishment
          </button>
        </div>
      </form>
    </div>
  );
}
