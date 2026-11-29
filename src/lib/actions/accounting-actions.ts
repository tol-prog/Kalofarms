"use server";

import { db, schema } from "@/db";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser, requireAdmin } from "@/lib/auth";
import { logActivity, describeChanges } from "@/lib/activity-log";
import { PETTY_CASH_METHOD } from "@/lib/petty-cash";

function str(fd: FormData, key: string): string | null {
  const v = fd.get(key);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

export async function createAccountingCategory(formData: FormData) {
  const session = await requireUser();
  const name = str(formData, "name") ?? "Unnamed Category";
  const type = (str(formData, "type") as "income" | "expense") ?? "expense";
  await db.insert(schema.accountingCategories).values({
    name,
    description: str(formData, "description"),
    type,
    taxLine: str(formData, "taxLine"),
  });
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "accounting_category_created",
    description: `${session.displayName} added a ${type} category: ${name}.`,
  });
  revalidatePath("/accounting/categories");
  redirect("/accounting/categories");
}

export async function createTransaction(formData: FormData) {
  const session = await requireUser();
  const type = (str(formData, "type") as "income" | "expense" | "transfer") ?? "expense";
  const amount = str(formData, "amount") ?? "0";
  await db.insert(schema.transactions).values({
    date: str(formData, "date") ?? new Date().toISOString().slice(0, 10),
    categoryId: str(formData, "categoryId"),
    type,
    amount,
    description: str(formData, "description"),
    paymentMethod: str(formData, "paymentMethod"),
    createdByUserId: session.userId,
  });
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "transaction_created",
    description: `${session.displayName} recorded a ${type} transaction of ETB ${amount}${
      str(formData, "description") ? ` (${str(formData, "description")})` : ""
    }.`,
  });
  revalidatePath("/accounting/transactions");
  revalidatePath("/dashboard");
  redirect("/accounting/transactions");
}

export async function createBudget(formData: FormData) {
  const session = await requireUser();
  const categoryId = str(formData, "categoryId");
  if (!categoryId) redirect("/accounting/budgeting");
  const budgetedAmount = str(formData, "budgetedAmount") ?? "0";
  await db.insert(schema.budgets).values({
    categoryId,
    periodStart: str(formData, "periodStart") ?? new Date().toISOString().slice(0, 10),
    periodEnd: str(formData, "periodEnd") ?? new Date().toISOString().slice(0, 10),
    budgetedAmount,
    notes: str(formData, "notes"),
  });
  const [category] = await db
    .select({ name: schema.accountingCategories.name })
    .from(schema.accountingCategories)
    .where(eq(schema.accountingCategories.id, categoryId))
    .limit(1);
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "budget_created",
    description: `${session.displayName} set a budget of ETB ${budgetedAmount} for ${category?.name ?? "a category"}.`,
  });
  revalidatePath("/accounting/budgeting");
  redirect("/accounting/budgeting");
}

/**
 * One line item the manager reported spending petty cash on — Transport,
 * Water bill, a repair, etc. Posted as an ordinary "expense" transaction so
 * it still rolls up into the P&L/Cash Flow reports like everything else;
 * the "Petty Cash" payment method is what ties it to this fund specifically.
 */
export async function createPettyCashExpense(formData: FormData) {
  const session = await requireUser();
  const amount = str(formData, "amount") ?? "0";
  const description = str(formData, "description");
  await db.insert(schema.transactions).values({
    date: str(formData, "date") ?? new Date().toISOString().slice(0, 10),
    categoryId: str(formData, "categoryId"),
    type: "expense",
    amount,
    description,
    paymentMethod: PETTY_CASH_METHOD,
    createdByUserId: session.userId,
  });
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "petty_cash_expense_logged",
    description: `${session.displayName} logged a petty cash expense of ETB ${amount}${description ? ` (${description})` : ""}.`,
  });
  revalidatePath("/accounting/petty-cash");
  revalidatePath("/accounting/transactions");
  revalidatePath("/dashboard");
  redirect("/accounting/petty-cash");
}

/**
 * Cash sent to the manager to top up the petty cash fund — the other half
 * of the same ledger as createPettyCashExpense. Posted as a "transfer" (not
 * income/expense) since it isn't revenue or a cost, it's just moving cash
 * the farm already has into the fund the manager draws from.
 */
export async function createPettyCashReplenishment(formData: FormData) {
  const session = await requireUser();
  const amount = str(formData, "amount") ?? "0";
  const description = str(formData, "description") ?? "Petty cash replenishment";
  await db.insert(schema.transactions).values({
    date: str(formData, "date") ?? new Date().toISOString().slice(0, 10),
    type: "transfer",
    amount,
    description,
    paymentMethod: PETTY_CASH_METHOD,
    createdByUserId: session.userId,
  });
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "petty_cash_replenishment_logged",
    description: `${session.displayName} sent ETB ${amount} to replenish petty cash${
      description !== "Petty cash replenishment" ? ` (${description})` : ""
    }.`,
  });
  revalidatePath("/accounting/petty-cash");
  revalidatePath("/accounting/transactions");
  revalidatePath("/dashboard");
  redirect("/accounting/petty-cash");
}

/**
 * Corrects a mistyped amount/date/description/category on an existing petty
 * cash entry (expense or replenishment) — admin-only, since this is money
 * already acted on. The entry's type (expense vs. replenishment) is never
 * changed here: that's a different kind of transaction with different
 * accounting meaning, so switching one into the other goes through delete +
 * re-add instead, never a silent type flip on an edit.
 *
 * Every edit logs a field-by-field diff to the Activity Log — nothing about
 * past Activity Log entries is ever touched or removed by this action, so
 * the full history of what this entry used to say stays intact even after
 * it's corrected.
 */
export async function updatePettyCashEntry(id: string, formData: FormData) {
  const session = await requireAdmin();
  const [existing] = await db.select().from(schema.transactions).where(eq(schema.transactions.id, id)).limit(1);
  if (!existing || existing.paymentMethod !== PETTY_CASH_METHOD) redirect("/accounting/petty-cash");

  const date = str(formData, "date") ?? existing.date;
  const amount = str(formData, "amount") ?? existing.amount;
  const description = str(formData, "description");
  const categoryId = existing.type === "expense" ? str(formData, "categoryId") : null;

  const [oldCategory, newCategory] = await Promise.all([
    existing.categoryId
      ? db
          .select({ name: schema.accountingCategories.name })
          .from(schema.accountingCategories)
          .where(eq(schema.accountingCategories.id, existing.categoryId))
          .then((r) => r[0]?.name ?? null)
      : Promise.resolve(null),
    categoryId
      ? db
          .select({ name: schema.accountingCategories.name })
          .from(schema.accountingCategories)
          .where(eq(schema.accountingCategories.id, categoryId))
          .then((r) => r[0]?.name ?? null)
      : Promise.resolve(null),
  ]);

  await db
    .update(schema.transactions)
    .set({ date, amount, description, categoryId })
    .where(eq(schema.transactions.id, id));

  const changes = describeChanges(
    { date: existing.date, amount: existing.amount, description: existing.description },
    { date, amount, description },
    { date: "Date", amount: "Amount", description: "Description" }
  );
  if (oldCategory !== newCategory) {
    changes.push(`Category: "${oldCategory ?? "(none)"}" → "${newCategory ?? "(none)"}"`);
  }

  const label = existing.type === "transfer" ? "replenishment" : "expense";
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: existing.type === "transfer" ? "petty_cash_replenishment_updated" : "petty_cash_expense_updated",
    description:
      changes.length > 0
        ? `${session.displayName} edited a petty cash ${label}: ${changes.join("; ")}.`
        : `${session.displayName} opened a petty cash ${label} for editing but changed nothing.`,
  });

  revalidatePath("/accounting/petty-cash");
  revalidatePath("/accounting/transactions");
  revalidatePath("/dashboard");
  redirect("/accounting/petty-cash");
}

/**
 * Permanently removes a mis-entered petty cash entry (admin-only). The
 * transaction row is deleted from the ledger and from every roll-up that
 * reads it (balance, P&L, Cash Flow) — but every detail of what's being
 * removed is written to the Activity Log FIRST, in full, so the record of
 * it having existed is preserved there even though the ledger row itself is
 * gone. Nothing about any other, earlier Activity Log entry is touched.
 */
export async function deletePettyCashEntry(id: string) {
  const session = await requireAdmin();
  const [existing] = await db.select().from(schema.transactions).where(eq(schema.transactions.id, id)).limit(1);
  if (!existing || existing.paymentMethod !== PETTY_CASH_METHOD) redirect("/accounting/petty-cash");

  let categoryName: string | null = null;
  if (existing.categoryId) {
    const [cat] = await db
      .select({ name: schema.accountingCategories.name })
      .from(schema.accountingCategories)
      .where(eq(schema.accountingCategories.id, existing.categoryId))
      .limit(1);
    categoryName = cat?.name ?? null;
  }

  const label = existing.type === "transfer" ? "replenishment" : "expense";
  await db.delete(schema.transactions).where(eq(schema.transactions.id, id));

  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: existing.type === "transfer" ? "petty_cash_replenishment_deleted" : "petty_cash_expense_deleted",
    description: `${session.displayName} deleted a petty cash ${label} of ETB ${existing.amount} dated ${existing.date}${
      existing.description ? ` (${existing.description})` : ""
    }${categoryName ? ` — category: ${categoryName}` : ""}. Removed from the ledger; this log entry is the permanent record of it.`,
  });

  revalidatePath("/accounting/petty-cash");
  revalidatePath("/accounting/transactions");
  revalidatePath("/dashboard");
  redirect("/accounting/petty-cash");
}
