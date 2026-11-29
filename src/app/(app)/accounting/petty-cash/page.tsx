import Link from "next/link";
import { getPettyCashBalance, getPettyCashTransactions } from "@/lib/petty-cash";
import { getSession } from "@/lib/auth";
import { formatMoney, formatDate } from "@/lib/format";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { deletePettyCashEntry } from "@/lib/actions/accounting-actions";
import { Plus, Pencil, Trash2 } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function PettyCashPage() {
  const [balance, entries, session] = await Promise.all([
    getPettyCashBalance(),
    getPettyCashTransactions(50),
    getSession(),
  ]);
  const isAdmin = session?.role === "admin";

  return (
    <div>
      <PageHeader title="Petty Cash" description="Cash sent to the farm manager and what it's been spent on" />

      <div className="kf-card p-6 mb-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Balance on hand</p>
            <p
              className="text-4xl font-bold leading-none mt-2"
              style={{ color: balance < 0 ? "var(--color-danger)" : "var(--color-app-text)" }}
            >
              {formatMoney(balance)}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link href="/accounting/petty-cash/expense" className="kf-btn-primary flex items-center gap-2">
              <Plus size={16} />
              Add Expense
            </Link>
            <Link href="/accounting/petty-cash/replenish" className="kf-btn-ghost">
              + Replenish
            </Link>
          </div>
        </div>
      </div>

      <div className="kf-card overflow-x-auto">
        <table className="w-full kf-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Type</th>
              <th>Description</th>
              <th>Category</th>
              <th>Amount</th>
              {isAdmin && <th></th>}
            </tr>
          </thead>
          <tbody>
            {entries.length === 0 && (
              <tr>
                <td colSpan={isAdmin ? 6 : 5} className="text-center text-gray-400 py-10">
                  No petty cash activity yet. Use &ldquo;Replenish&rdquo; to record cash sent to the manager, then
                  &ldquo;Add Expense&rdquo; for whatever it gets spent on.
                </td>
              </tr>
            )}
            {entries.map((e) => {
              const isReplenishment = e.type === "transfer";
              const boundDelete = deletePettyCashEntry.bind(null, e.id);
              return (
                <tr key={e.id}>
                  <td>{formatDate(e.date)}</td>
                  <td>{isReplenishment ? "Replenishment" : "Expense"}</td>
                  <td>{e.description ?? "—"}</td>
                  <td>{e.categoryName ?? "—"}</td>
                  <td>
                    <Badge variant={isReplenishment ? "active" : "danger"}>
                      {isReplenishment ? "+" : "-"}
                      {formatMoney(e.amount)}
                    </Badge>
                  </td>
                  {isAdmin && (
                    <td>
                      <div className="flex items-center gap-1 justify-end">
                        <Link
                          href={`/accounting/petty-cash/${e.id}/edit`}
                          className="p-1.5 rounded text-gray-500 hover:text-[--color-primary]"
                          title="Edit this entry"
                        >
                          <Pencil size={14} />
                        </Link>
                        <form action={boundDelete}>
                          <button
                            type="submit"
                            className="p-1.5 rounded text-gray-500 hover:text-[--color-danger]"
                            title="Delete this entry"
                          >
                            <Trash2 size={14} />
                          </button>
                        </form>
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
