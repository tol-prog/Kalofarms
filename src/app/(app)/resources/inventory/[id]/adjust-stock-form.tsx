"use client";

import { DuplicateWarning, useDuplicateAction } from "@/components/ui/duplicate-warning";
import type { DuplicateState } from "@/lib/duplicate-check";

export function AdjustStockForm({
  action,
  unit,
  isFeedItem,
}: {
  action: (prev: DuplicateState, formData: FormData) => Promise<DuplicateState>;
  unit: string;
  isFeedItem: boolean;
}) {
  const { state, pending, onSubmit } = useDuplicateAction(action);

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div>
        <label className="kf-label">Action</label>
        <select name="type" className="kf-input" defaultValue="add">
          <option value="add">Add</option>
          <option value="remove">Remove</option>
          <option value="adjust">Set exact amount</option>
          {isFeedItem && <option value="feeding_consume">Used Internally (Kalo Flock Feed)</option>}
          {isFeedItem && <option value="sold">Sold</option>}
        </select>
      </div>
      <div>
        <label className="kf-label">Amount ({unit})</label>
        <input type="number" step="0.01" name="amount" required className="kf-input" />
      </div>
      <div>
        <label className="kf-label">Price paid per unit (ETB)</label>
        <input type="number" step="0.01" name="unitCost" className="kf-input" placeholder="Only used for Add" />
        <p className="text-xs text-gray-400 mt-1">
          Only applied when Action is Add. Remove / Set exact amount / Used Internally / Sold change quantity only,
          never cost.
        </p>
      </div>
      <div>
        {/* Feed only ever leaves as sold or used internally by Kalo, so
            this doubles as the buyer's name rather than a free note. */}
        <label className="kf-label">{isFeedItem ? "Buyer Name (if sold)" : "Notes"}</label>
        <input
          type="text"
          name="notes"
          className="kf-input"
          placeholder={isFeedItem ? "Who bought or received this feed?" : undefined}
        />
      </div>
      <DuplicateWarning message={state?.duplicate} pending={pending} />
      <button type="submit" disabled={pending} className="kf-btn-primary w-full">
        Save
      </button>
    </form>
  );
}
