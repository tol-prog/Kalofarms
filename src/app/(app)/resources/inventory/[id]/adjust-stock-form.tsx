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
  // Sold feed is genuinely priced and talked about by the quintal, so that
  // action defaults to Quintals. Used Internally has always been logged as a
  // plain kilogram number (no price attached) — default it to Kilograms so
  // typing the usual kg amount there isn't silently reinterpreted as a much
  // larger quintal figure.
  const [amountUnit, setAmountUnit] = useState<"quintal" | "kg">("quintal");

  const isKg = /kilogram|^kgs?$/i.test(unit);
  const perQuintal = isKg && (type === "sold" || type === "feeding_consume");
  const kgAmount = perQuintal && amountUnit === "quintal" ? Number(amount) * 100 : Number(amount);
  const total = (kgAmount / (isKg ? 100 : 1)) * Number(price);
  const showTotal = type === "sold" && Number.isFinite(total) && total > 0;

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div>
        <label className="kf-label">Action</label>
        <select
          name="type"
          className="kf-input"
          value={type}
          onChange={(e) => {
            const newType = e.target.value as ActionType;
            setType(newType);
            // Re-default the unit picker for whichever action was just
            // chosen, so switching actions never carries over a stale
            // Quintals/Kilograms choice from a previous selection.
            setAmountUnit(newType === "feeding_consume" ? "kg" : "quintal");
          }}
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
        <label className="kf-label">Amount ({perQuintal ? (amountUnit === "quintal" ? "quintals" : "kg") : unit})</label>
        <div className="flex gap-2">
          <input
            type="number"
            step="0.01"
            name="amount"
            required
            className="kf-input flex-1"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          {perQuintal && (
            <select
              name="amountUnit"
              className="kf-input w-32"
              value={amountUnit}
              onChange={(e) => setAmountUnit(e.target.value as "quintal" | "kg")}
            >
              <option value="quintal">Quintals</option>
              <option value="kg">Kilograms</option>
            </select>
          )}
        </div>
        {perQuintal && (
          <p className="text-xs text-gray-500 mt-1">
            1 quintal = 100 kg. Use 0.5 for one 50 kg pack.
            {Number(amount) > 0 && ` That is ${kgAmount.toLocaleString("en-US", { maximumFractionDigits: 2 })} kg.`}
          </p>
        )}
      </div>

      {type === "sold" && (
        <div>
          <label className="kf-label">Selling price per {isKg ? "quintal" : unit} (ETB)</label>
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
      <DuplicateWarning message={state?.unitCheck} pending={pending} title="Please check the units" />
      <button type="submit" disabled={pending} className="kf-btn-primary w-full">
        Save
      </button>
    </form>
  );
}
