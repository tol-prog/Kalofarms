import Link from "next/link";
import { db, schema } from "@/db";
import { asc, eq } from "drizzle-orm";
import { PageHeader } from "@/components/ui/page-header";
import { createPettyCashExpense } from "@/lib/actions/accounting-actions";

export default async function PettyCashExpensePage() {
  const categories = await db
    .select()
    .from(schema.accountingCategories)
    .where(eq(schema.accountingCategories.type, "expense"))
    .orderBy(asc(schema.accountingCategories.name));

  return (
    <div>
      <PageHeader title="Add Petty Cash Expense" description="One line from the manager's report" />
      <form action={createPettyCashExpense} className="kf-card p-6 max-w-lg space-y-4">
        <div>
          <label className="kf-label">What was it for?</label>
          <input
            name="description"
            required
            autoFocus
            className="kf-input"
            placeholder="e.g. Transport Afroomiyaa, Water bill payment…"
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="kf-label">Amount (ETB)</label>
            <input type="number" step="0.01" min="0" name="amount" required inputMode="decimal" className="kf-input" />
          </div>
          <div>
            <label className="kf-label">Date</label>
            <input type="date" name="date" required className="kf-input" defaultValue={new Date().toISOString().slice(0, 10)} />
          </div>
        </div>

        <div>
          <label className="kf-label">Category (optional)</label>
          <select name="categoryId" className="kf-input" defaultValue="">
            <option value="">Uncategorized</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <p className="text-xs text-gray-500 mt-1.5">
            Want finer categories like Transport or Repairs &amp; Maintenance? Add them under{" "}
            <Link href="/accounting/categories/new" className="text-[--color-primary] font-medium">
              Accounting → Categories
            </Link>{" "}
            and they&apos;ll show up here.
          </p>
        </div>

        <div className="flex items-center justify-between pt-1">
          <Link href="/accounting/petty-cash" className="kf-btn-ghost">
            Cancel
          </Link>
          <button type="submit" className="kf-btn-primary">
            Save Expense
          </button>
        </div>
      </form>
    </div>
  );
}
