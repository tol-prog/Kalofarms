import { notFound } from "next/navigation";
import { db, schema } from "@/db";
import { eq } from "drizzle-orm";
import { PageHeader } from "@/components/ui/page-header";
import { logTreatment } from "@/lib/actions/livestock-actions";
import { LogTreatmentForm } from "./log-treatment-form";

export const dynamic = "force-dynamic";

/**
 * Dedicated, minimal "Treatment" screen for one flock — reached only from
 * the dashboard's Layer Chickens quick actions. Separate from the generic
 * per-animal Record Activity form (still on the animal's own page for
 * fuller data entry); this one is fixed to this animal and this one task.
 */
export default async function LogTreatmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [animal] = await db.select().from(schema.livestock).where(eq(schema.livestock.id, id)).limit(1);
  if (!animal) notFound();

  const boundLogTreatment = logTreatment.bind(null, id);

  return (
    <div className="max-w-md mx-auto">
      <PageHeader
        title="Treatment"
        description={`${animal.nameOrLabel}${animal.internalId ? ` · ${animal.internalId}` : ""}`}
      />
      <div className="kf-card p-5">
        <LogTreatmentForm action={boundLogTreatment} />
      </div>
    </div>
  );
}
