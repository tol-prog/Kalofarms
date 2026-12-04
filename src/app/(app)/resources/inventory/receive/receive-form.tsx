"use client";

import { PackagePlus } from "lucide-react";
import { DuplicateWarning, useDuplicateAction } from "@/components/ui/duplicate-warning";
import type { DuplicateState } from "@/lib/duplicate-check";

type Item = { id: string; name: string; variety: string | null; quantityAvailable: string; unit: string };

export function ReceiveForm({
  action,
  items,
}: {
  action: (prev: DuplicateState, formData: FormData) => Promise<DuplicateState>;
  items: Item[];
}) {
  const { state, pending, onSubmit } = useDuplicateAction(action);

  return (
    <form onSubmit={onSubmit} className="kf-card p-5 space-y-4">
      <div>
        <label className="kf-label">Item</label>
        <select name="itemId" required className="kf-input" defaultValue="">
          <option value="" disabled>
            Choose an item…
          </option>
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
              {item.variety ? ` (${item.variety})` : ""} — {item.quantityAvailable} {item.unit} in stock
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="kf-label">Amount received</label>
        <input
          type="number"
          step="0.01"
          min="0"
          inputMode="decimal"
          name="amount"
          required
          className="kf-input text-lg"
          placeholder="0"
        />
      </div>
      <div>
        <label className="kf-label">Price paid per unit (ETB)</label>
        <input
          type="number"
          step="0.01"
          min="0"
          inputMode="decimal"
          name="unitCost"
          className="kf-input text-lg"
          placeholder="0"
        />
        <p className="text-xs text-gray-400 mt-1">Prices change — this updates the item&apos;s weighted-average cost.</p>
      </div>
      <div>
        <label className="kf-label">Unloading cost (ETB, total)</label>
        <input
          type="number"
          step="0.01"
          min="0"
          inputMode="decimal"
          name="unloadingCost"
          className="kf-input text-lg"
          placeholder="0"
        />
        <p className="text-xs text-gray-400 mt-1">
          Total to unload this delivery, not per unit — folded into the cost used for recipes and logged as a Petty
          Cash expense automatically.
        </p>
      </div>
      <div>
        <label className="kf-label">Notes</label>
        <input type="text" name="notes" className="kf-input" placeholder="e.g. supplier, delivery note #" />
      </div>
      <DuplicateWarning message={state?.duplicate} pending={pending} />
      <button
        type="submit"
        disabled={pending}
        className="kf-btn-primary w-full flex items-center justify-center gap-2 py-2.5"
      >
        <PackagePlus size={16} /> Add to Inventory
      </button>
    </form>
  );
}
