import { db, schema } from "@/db";
import { and, eq, gte, sql } from "drizzle-orm";

/**
 * Shape returned by server actions when a likely duplicate entry is found.
 * Forms render it with <DuplicateWarning/> and re-submit with
 * confirmDuplicate=1 when the user chooses "Save anyway".
 */
export type DuplicateState = { duplicate?: string; unitCheck?: string; error?: string } | null;

/** Nairobi/Addis time, UTC+3, no DST. */
const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;

export function isConfirmed(formData: FormData): boolean {
  return formData.get("confirmDuplicate") === "1";
}

/** Start of the current calendar day in EAT, as a UTC Date. */
export function startOfTodayEat(now = new Date()): Date {
  const eat = new Date(now.getTime() + EAT_OFFSET_MS);
  eat.setUTCHours(0, 0, 0, 0);
  return new Date(eat.getTime() - EAT_OFFSET_MS);
}

export function formatEatTime(d: Date): string {
  const eat = new Date(d.getTime() + EAT_OFFSET_MS);
  const h = eat.getUTCHours();
  const m = String(eat.getUTCMinutes()).padStart(2, "0");
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${suffix}`;
}

function sameNumber(a: string | number | null | undefined, b: string | number | null | undefined) {
  if (a === null || a === undefined || b === null || b === undefined) return false;
  return Number(a) === Number(b);
}

/**
 * A harvest (milk or eggs) for the same animal/batch, same date and same
 * figures already exists. Returns a human-readable warning, or null.
 */
export async function findDuplicateHarvest(opts: {
  livestockId: string;
  date: string;
  yieldAmount: string | null;
  yieldUnit: string | null;
  regularEggs: number | null;
  oversizedEggs: number | null;
  brokenEggs: number | null;
  label: string;
}): Promise<string | null> {
  const rows = await db
    .select()
    .from(schema.livestockActivity)
    .where(
      and(
        eq(schema.livestockActivity.livestockId, opts.livestockId),
        eq(schema.livestockActivity.type, "harvest"),
        eq(schema.livestockActivity.date, opts.date),
      ),
    );

  const isEggs = opts.regularEggs !== null || opts.oversizedEggs !== null || opts.brokenEggs !== null;
  for (const r of rows) {
    const match = isEggs
      ? (r.regularEggs ?? 0) === (opts.regularEggs ?? 0) &&
        (r.oversizedEggs ?? 0) === (opts.oversizedEggs ?? 0) &&
        (r.brokenEggs ?? 0) === (opts.brokenEggs ?? 0)
      : sameNumber(r.yieldAmount, opts.yieldAmount) &&
        (r.yieldUnit ?? "").toLowerCase() === (opts.yieldUnit ?? "").toLowerCase();
    if (match) {
      const when = formatEatTime(r.createdAt);
      const what = isEggs
        ? `${(opts.regularEggs ?? 0) + (opts.oversizedEggs ?? 0) + (opts.brokenEggs ?? 0)} eggs`
        : `${Number(opts.yieldAmount)} ${opts.yieldUnit ?? ""}`.trim();
      return `${opts.label} already has a harvest of ${what} recorded for ${opts.date} (saved at ${when}). Is this the same entry?`;
    }
  }
  return null;
}

/**
 * Stock "add" for the same item with the same amount and unit cost already
 * saved today (EAT). Returns a human-readable warning, or null.
 */
export async function findDuplicateStockAdd(opts: {
  itemId: string;
  itemName: string;
  amount: number;
  unitCost: number | null;
}): Promise<string | null> {
  const since = startOfTodayEat();
  const rows = await db
    .select()
    .from(schema.inventoryTransactions)
    .where(
      and(
        eq(schema.inventoryTransactions.itemId, opts.itemId),
        eq(schema.inventoryTransactions.type, "add"),
        gte(schema.inventoryTransactions.createdAt, since),
        sql`${schema.inventoryTransactions.amount}::numeric = ${opts.amount}`,
      ),
    );

  for (const r of rows) {
    const costMatches =
      opts.unitCost === null || r.unitCost === null
        ? opts.unitCost === null && r.unitCost === null
        : Number(r.unitCost) === opts.unitCost;
    if (costMatches) {
      return `${opts.itemName}: ${opts.amount} was already added today at ${formatEatTime(r.createdAt)}${
        opts.unitCost !== null ? ` at the same unit cost (${opts.unitCost})` : ""
      }. Is this the same delivery?`;
    }
  }
  return null;
}
