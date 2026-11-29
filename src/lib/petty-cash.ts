import "server-only";
import { db, schema } from "@/db";
import { desc, eq, sql } from "drizzle-orm";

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
