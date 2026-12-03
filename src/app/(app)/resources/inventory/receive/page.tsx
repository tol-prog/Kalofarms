import { db, schema } from "@/db";
import { asc } from "drizzle-orm";
import { PageHeader } from "@/components/ui/page-header";
import { quickAddInventory } from "@/lib/actions/resources-actions";
import { ReceiveForm } from "./receive-form";

export const dynamic = "force-dynamic";

/**
 * "Add Inventory" from the dashboard. Only ever restocks an item that
 * already exists in the Inventory list — new inventory TYPES are created
 * from the Inventory section itself (New Inventory Type), never from here.
 */
export default async function ReceiveInventoryPage() {
  const items = await db
    .select()
    .from(schema.inventoryItems)
    .orderBy(asc(schema.inventoryItems.name));

  return (
    <div className="max-w-xl">
      <PageHeader title="Add Inventory" description="Record stock received for an existing item." />

      {items.length === 0 ? (
        <div className="kf-card p-8 text-center text-gray-400">No inventory items yet.</div>
      ) : (
        <ReceiveForm action={quickAddInventory} items={items} />
      )}
    </div>
  );
}
