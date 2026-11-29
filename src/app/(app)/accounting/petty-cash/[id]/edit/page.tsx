import Link from "next/link";
import { notFound } from "next/navigation";
import { db, schema } from "@/db";
import { asc, eq } from "drizzle-orm";
import { PageHeader } from "@/components/ui/page-header";
import { updatePettyCashEntry } from "@/lib/actions/accounting-actions";
import { PETTY_CASH_METHOD } from "@/lib/petty-cash";

export default async function PettyCashEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const [entry] = await db.select().from(schema.transactions).where(eq(schema.transactions.id, id)).limit(1);
  if (!entry || entry.paymentMethod !== PETTY_CASH_METHOD) notFound();

  const isReplenishment = entry.type === "transfer";

  const categories = isReplenishment
    ? []
    : await db
        .select()
        .from(schema.accountingCategories)
        .where(eq(schema.accountingCategories.type, "expense"))
        .orderBy(asc(schema.accountingCategories.name));

  const boundUpdate = updatePettyCashEntry.bind(null, id);

  return (
    <div>
      <PageHeader
        title={`Edit Petty Cash ${isReplenishment ? "Replenishment" : "Expense"}`}
        description="Correct a mistyped amount, date, description, or category — the original and the correction both stay in the Activity Log."
      />
      <form action={boundUpdate} className="kf-card p-6 max-w-lg space-y-4">
        <div>
          <label className="kf-label">What was it for?</label>
          <input
            name="description"
            autoFocus
            className="kf-input"
            defaultValue={entry.description ?? ""}
            placeholder={isReplenishment ? "e.g. Petty cash top-up" : "e.g. Transport Afroomiyaa, Water bill payment…"}
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="kf-label">Amount (ETB)</label>
            <input
              type="number"
              step="0.01"
              min="0"
              name="amount"
              required
              inputMode="decimal"
              className="kf-input"
              defaultValue={entry.amount}
            />
          </div>
          <div>
            <label className="kf-label">Date</label>
            <input type="date" name="date" required className="kf-input" defaultValue={entry.date} />
          </div>
        </div>

        {!isReplenishment && (
          <div>
            <label className="kf-label">Category (optional)</label>
            <select name="categoryId" className="kf-input" defaultValue={entry.categoryId ?? ""}>
              <option value="">Uncategorized</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label className="kf-label">Type</label>
          <p className="text-sm text-gray-500">
            {isReplenishment ? "Replenishment" : "Expense"} — the type can&apos;t be changed here. Delete this entry and
            add a new one instead if it was logged as the wrong type.
          </p>
        </div>

        <div className="flex items-center justify-between pt-1">
          <Link href="/accounting/petty-cash" className="kf-btn-ghost">
            Cancel
          </Link>
          <button type="submit" className="kf-btn-primary">
            Save Changes
          </button>
        </div>
      </form>
    </div>
  );
}
