import "server-only";
import { db, schema } from "@/db";
import { desc, eq, ilike, sql } from "drizzle-orm";
import { logActivity } from "@/lib/activity-log";

/**
 * Petty cash is modeled as ordinary accounting transactions tagged with this
 * payment method, rather than a brand-new table — it reuses the same
 * categories, the same P&L/Cash Flow roll-ups, and the same Activity Log
 * everything else already goes through. A "transfer" is cash sent to the
 * manager (replenishing the fund); an "expense" is a line item he reports
 * spending it on. Balance = every replenishment minus every expense, which
 * is exactly the arithmetic a hand-kept petty cash report already does —
 * this just keeps it from ever being added up wrong.
 */
export const PETTY_CASH_METHOD = "Petty Cash";

export async function getPettyCashBalance(): Promise<number> {
  const [row] = await db
    .select({
      replenished: sql<string>`coalesce(sum(case when ${schema.transactions.type} = 'transfer' then ${schema.transactions.amount} else 0 end), 0)`,
      spent: sql<string>`coalesce(sum(case when ${schema.transactions.type} = 'expense' then ${schema.transactions.amount} else 0 end), 0)`,
    })
    .from(schema.transactions)
    .where(eq(schema.transactions.paymentMethod, PETTY_CASH_METHOD));
  const replenished = parseFloat(row?.replenished ?? "0");
  const spent = parseFloat(row?.spent ?? "0");
  return replenished - spent;
}

export async function getPettyCashTransactions(limit = 25) {
  return db
    .select({
      id: schema.transactions.id,
      date: schema.transactions.date,
      type: schema.transactions.type,
      amount: schema.transactions.amount,
      description: schema.transactions.description,
      categoryName: schema.accountingCategories.name,
      createdAt: schema.transactions.createdAt,
    })
    .from(schema.transactions)
    .leftJoin(schema.accountingCategories, eq(schema.transactions.categoryId, schema.accountingCategories.id))
    .where(eq(schema.transactions.paymentMethod, PETTY_CASH_METHOD))
    .orderBy(desc(schema.transactions.date), desc(schema.transactions.createdAt))
    .limit(limit);
}

export async function getLastPettyCashEntry() {
  const [row] = await getPettyCashTransactions(1);
  return row ?? null;
}

/** The category unloading-cost petty cash expenses are filed under (see
 * recordUnloadingCostExpense below). Created lazily on first actual use,
 * rather than at install time, so a farm that never records an unloading
 * cost never gets an empty category cluttering Accounting > Categories. */
export const UNLOADING_CATEGORY_NAME = "Unloading / Logistics";

async function resolveUnloadingCategoryId(): Promise<string> {
  const [existing] = await db
    .select({ id: schema.accountingCategories.id })
    .from(schema.accountingCategories)
    .where(ilike(schema.accountingCategories.name, UNLOADING_CATEGORY_NAME))
    .limit(1);
  if (existing) return existing.id;
  const [created] = await db
    .insert(schema.accountingCategories)
    .values({ name: UNLOADING_CATEGORY_NAME, type: "expense" })
    .returning();
  return created.id;
}

/**
 * Records the unloading cost of a stock receipt as its own Petty Cash
 * expense, in the SAME submission that received the stock — not a separate
 * "Add Expense" step. Called from resources-actions.ts whenever an "add" (or
 * opening-stock) receipt is saved with a nonzero unloading cost.
 *
 * Petty cash is allowed to go negative (the balance above is always a live
 * sum(transfers) - sum(expenses), with no floor), so this never blocks on
 * insufficient funds — it just reduces the balance, same as any other
 * logged expense, until the manager is next replenished.
 */
export async function recordUnloadingCostExpense(params: {
  amount: number;
  itemId: string;
  itemName: string;
  quantity: number;
  unit: string;
  userId: string;
  userName: string;
}): Promise<void> {
  const categoryId = await resolveUnloadingCategoryId();
  const description = `Unloading cost — ${params.itemName} (${params.quantity} ${params.unit})`;
  await db.insert(schema.transactions).values({
    date: new Date().toISOString().slice(0, 10),
    categoryId,
    type: "expense",
    amount: String(params.amount),
    description,
    paymentMethod: PETTY_CASH_METHOD,
    relatedInventoryItemId: params.itemId,
    createdByUserId: params.userId,
  });
  await logActivity({
    userId: params.userId,
    userName: params.userName,
    action: "petty_cash_expense_logged",
    description: `${params.userName} logged a petty cash expense of ETB ${params.amount} (${description}).`,
  });
}
