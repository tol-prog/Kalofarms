"use client";

import { useState } from "react";
import { DuplicateWarning, useDuplicateAction } from "@/components/ui/duplicate-warning";
import type { DuplicateState } from "@/lib/duplicate-check";

type ActionType = "add" | "remove" | "adjust" | "feeding_consume" | "sold";

export function AdjustStockForm({
  action,
  unit,
  isFeedItem,
  animalGroup,
}: {
  action: (prev: DuplicateState, formData: FormData) => Promise<DuplicateState>;
  unit: string;
  isFeedItem: boolean;
  /** Which animals this feed is for (e.g. "Cows"), shown when it is used internally. */
  animalGroup: string | null;
}) {
  const { state, pending, onSubmit } = useDuplicateAction(action);
  const [type, setType] = useState<ActionType>("add");
  const [amount, setAmount] = useState("");
  const [price, setPrice] = useState("");

  const total = Number(amount) * Number(price);
  const showTotal = type === "sold" && Number.isFinite(total) && total > 0;

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div>
        <label className="kf-label">Action</label>
        <select
          name="type"
          className="kf-input"
          value={type}
          onChange={(e) => setType(e.target.value as ActionType)}
        >
          <option value="add">Add</option>
          <option value="remove">Remove</option>
          <option value="adjust">Set exact amount</option>
          {isFeedItem && <option value="feeding_consume">Used Internally (Kalo Flock Feed)</option>}
          {isFeedItem && <option value="sold">Sold</option>}
        </select>
        {type === "feeding_consume" && animalGroup && (
          <p className="text-xs text-gray-500 mt-1">Will be recorded as used for {animalGroup}.</p>
        )}
      </div>
      <div>
        <label className="kf-label">Amount ({unit})</label>
        <input
          type="number"
          step="0.01"
          name="amount"
          required
          className="kf-input"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </div>

      {type === "sold" && (
        <div>
          <label className="kf-label">Selling price per {unit} (ETB)</label>
          <input
            type="number"
            step="0.01"
            min="0"
            inputMode="decimal"
            name="salePrice"
            required
            className="kf-input"
            placeholder="0"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
          {showTotal && (
            <p className="text-xs text-gray-500 mt-1">
              Total sale: ETB {total.toLocaleString("en-US", { maximumFractionDigits: 2 })}. This is recorded as income.
            </p>
          )}
        </div>
      )}

      {type !== "sold" && (
        <div>
          <label className="kf-label">Price paid per unit (ETB)</label>
          <input type="number" step="0.01" name="unitCost" className="kf-input" placeholder="Only used for Add" />
          <p className="text-xs text-gray-400 mt-1">
            Only applied when Action is Add. Remove / Set exact amount / Used Internally change quantity only, never
            cost.
          </p>
        </div>
      )}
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
      {state?.error && (
        <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">
          {state.error}
        </div>
      )}
      <DuplicateWarning message={state?.duplicate} pending={pending} />
      <button type="submit" disabled={pending} className="kf-btn-primary w-full">
        Save
      </button>
    </form>
  );
}
