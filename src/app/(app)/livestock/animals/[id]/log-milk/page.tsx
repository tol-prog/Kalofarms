import { notFound } from "next/navigation";
import { db, schema } from "@/db";
import { eq } from "drizzle-orm";
import { PageHeader } from "@/components/ui/page-header";
import { logMilk } from "@/lib/actions/livestock-actions";
import { LogMilkForm } from "./log-milk-form";

export const dynamic = "force-dynamic";

/**
 * Dedicated, minimal "Log Milk" screen for one specific cow — reached only
 * from the dashboard's Dairy Cows card. Deliberately separate from the
 * generic per-animal Record Activity form (that one still exists on the
 * animal's own detail page, for anyone doing fuller data entry); this one
 * is fixed to this animal and this one task, nothing else to pick.
 */
export default async function LogMilkPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [animal] = await db.select().from(schema.livestock).where(eq(schema.livestock.id, id)).limit(1);
  if (!animal) notFound();

  const boundLogMilk = logMilk.bind(null, id);

  return (
    <div className="max-w-md mx-auto">
      <PageHeader
        title="Log Milk"
        description={`${animal.nameOrLabel}${animal.internalId ? ` · ${animal.internalId}` : ""}`}
      />
      <div className="kf-card p-5">
        <LogMilkForm action={boundLogMilk} />
      </div>
    </div>
  );
}
