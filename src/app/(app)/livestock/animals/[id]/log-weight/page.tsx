import { notFound } from "next/navigation";
import { db, schema } from "@/db";
import { eq } from "drizzle-orm";
import { PageHeader } from "@/components/ui/page-header";
import { logWeightAndFeed } from "@/lib/actions/livestock-actions";
import { LogWeightForm } from "./log-weight-form";

export const dynamic = "force-dynamic";

/**
 * Dedicated, minimal "Weigh & Feed" screen for one flock — reached only
 * from the dashboard's Layer Chickens quick actions. Separate from the
 * generic per-animal Record Activity form (still on the animal's own page
 * for fuller data entry); this one is fixed to this animal and this one
 * task, and saves weight + feed amount together in a single entry.
 */
export default async function LogWeightPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [animal] = await db.select().from(schema.livestock).where(eq(schema.livestock.id, id)).limit(1);
  if (!animal) notFound();

  const boundLogWeight = logWeightAndFeed.bind(null, id);

  return (
    <div className="max-w-md mx-auto">
      <PageHeader
        title="Weigh & Feed"
        description={`${animal.nameOrLabel}${animal.internalId ? ` · ${animal.internalId}` : ""}`}
      />
      <div className="kf-card p-5">
        <LogWeightForm action={boundLogWeight} />
      </div>
    </div>
  );
}
