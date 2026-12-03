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
  pricePerQuintal: number;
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
  if (prices.length > 0) {
    const ref = median(prices);
    if (p / ref < 0.4 || p / ref > 2.5) {
      const perKgHint =
        p * KG_PER_QUINTAL > ref * 0.5 && p * KG_PER_QUINTAL < ref * 2
          ? " This looks like a price per kg."
          : "";
      problems.push(
        `ETB ${fmt(p)} per quintal is far from recent sales of this feed (about ETB ${fmt(ref)} per quintal).${perKgHint}`,
      );
    }
  } else if (p < 500) {
    problems.push(`ETB ${fmt(p)} per quintal is very low. Did you enter the price per kg?`);
  } else if (p > 50000) {
    problems.push(`ETB ${fmt(p)} per quintal is very high. Did you enter a total instead of a price per quintal?`);
  }

  return problems.length ? problems.join(" ") : null;
}
