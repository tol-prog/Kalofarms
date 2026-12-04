import { db, schema } from "@/db";
import { and, desc, eq, ilike } from "drizzle-orm";

/** Feed is stocked in kilograms but sold in quintals. */
export const KG_PER_QUINTAL = 100;

/** Round to 2 decimal places (kg and ETB amounts). */
export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function fmt(n: number): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Soft check for a quantity typed in kilograms that looks like it was meant
 * as quintals (e.g. 1.5 typed for a 150 kg use). Returns a warning or null.
 */
export function checkSmallKgQuantity(kg: number): string | null {
  if (kg > 0 && kg < 10) {
    return `${fmt(kg)} kg is a very small amount. If you meant ${fmt(kg)} quintals, that is ${fmt(
      kg * KG_PER_QUINTAL,
    )} kg.`;
  }
  return null;
}

/**
 * Soft checks for a feed sale: quantity and price. Prices are per quintal.
 * Returns a combined, human-readable warning, or null when it all looks right.
 */
export async function checkSaleUnits(opts: {
  itemId: string;
  typedAmount: number;
  unit: "quintal" | "kg";
  /** The price converted to ETB per quintal (what is stored and compared). */
  pricePerQuintal: number;
  /** The price as typed, and the unit the person chose for it. */
  typedPrice: number;
  priceUnit: "quintal" | "kg";
}): Promise<string | null> {
  const problems: string[] = [];

  // Quantity
  if (opts.unit === "kg") {
    const small = checkSmallKgQuantity(opts.typedAmount);
    if (small) problems.push(small);
  } else if (opts.typedAmount >= 20) {
    problems.push(
      `${fmt(opts.typedAmount)} quintals is ${fmt(opts.typedAmount * KG_PER_QUINTAL)} kg. If you meant ${fmt(
        opts.typedAmount,
      )} kg, switch the unit to Kilograms.`,
    );
  }

  // Price per quintal, compared with this feed's recent sales when there are
  // some, otherwise against a plain sanity range.
  const recent = await db
    .select({ description: schema.transactions.description })
    .from(schema.transactions)
    .where(
      and(
        eq(schema.transactions.relatedInventoryItemId, opts.itemId),
        eq(schema.transactions.type, "income"),
        ilike(schema.transactions.description, "%/quintal%"),
      ),
    )
    .orderBy(desc(schema.transactions.createdAt))
    .limit(5);
  const prices = recent
    .map((r) => /at ETB ([\d,.]+)\/quintal/.exec(r.description ?? "")?.[1])
    .map((v) => (v ? Number(v.replace(/,/g, "")) : NaN))
    .filter((n) => Number.isFinite(n) && n > 0);

  const p = opts.pricePerQuintal;
  const t = opts.typedPrice;
  const priceLabel =
    opts.priceUnit === "kg"
      ? `ETB ${fmt(t)} per kg (ETB ${fmt(p)} per quintal)`
      : `ETB ${fmt(p)} per quintal`;
  if (prices.length > 0) {
    const ref = median(prices);
    if (p / ref < 0.4 || p / ref > 2.5) {
      let hint = "";
      if (opts.priceUnit === "quintal" && t * KG_PER_QUINTAL > ref * 0.5 && t * KG_PER_QUINTAL < ref * 2) {
        hint = " This looks like a price per kg. Switch the price unit to per kg.";
      } else if (opts.priceUnit === "kg" && t > ref * 0.4 && t < ref * 2.5) {
        hint = " This looks like a price per quintal. Switch the price unit to per quintal.";
      }
      problems.push(
        `${priceLabel} is far from recent sales of this feed (about ETB ${fmt(ref)} per quintal).${hint}`,
      );
    }
  } else if (p < 500) {
    problems.push(
      `${priceLabel} is very low.${opts.priceUnit === "quintal" ? " Did you enter the price per kg? Switch the price unit to per kg." : ""}`,
    );
  } else if (p > 50000) {
    problems.push(
      `${priceLabel} is very high.${
        opts.priceUnit === "kg"
          ? " Did you enter the price per quintal? Switch the price unit to per quintal."
          : " Did you enter a total instead of a price per quintal?"
      }`,
    );
  }

  return problems.length ? problems.join(" ") : null;
}
