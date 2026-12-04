"use server";

import { db, schema } from "@/db";
import { eq, inArray, asc, ilike } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser, requireAdmin } from "@/lib/auth";
import type { SessionPayload } from "@/lib/session";
import { logActivity, describeChanges } from "@/lib/activity-log";
import { findDuplicateStockAdd, isConfirmed, type DuplicateState } from "@/lib/duplicate-check";
import { animalGroupForFeed, salesCategoryNameForFeed } from "@/lib/feed-attribution";
import { KG_PER_QUINTAL, checkSaleUnits, checkSmallKgQuantity, round2 } from "@/lib/unit-check";
import { recordUnloadingCostExpense } from "@/lib/petty-cash";

function str(fd: FormData, key: string): string | null {
  const v = fd.get(key);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

// --- Equipment ----------------------------------------------------------

export async function createEquipment(formData: FormData) {
  const session = await requireUser();
  const name = str(formData, "name") ?? "Unnamed Equipment";
  await db.insert(schema.equipment).values({
    name,
    type: str(formData, "type"),
    make: str(formData, "make"),
    model: str(formData, "model"),
    purchaseDate: str(formData, "purchaseDate"),
    purchasePrice: str(formData, "purchasePrice"),
    status: (str(formData, "status") as "operational" | "needs_service" | "out_of_service" | "sold") ?? "operational",
    notes: str(formData, "notes"),
  });
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "equipment_created",
    description: `${session.displayName} added equipment: ${name}.`,
  });
  revalidatePath("/resources/equipment");
  redirect("/resources/equipment");
}

export async function addEquipmentMaintenance(equipmentId: string, formData: FormData) {
  const session = await requireUser();
  const description = str(formData, "description") ?? "Service";
  await db.insert(schema.equipmentMaintenance).values({
    equipmentId,
    date: str(formData, "date") ?? new Date().toISOString().slice(0, 10),
    description,
    cost: str(formData, "cost"),
    performedBy: str(formData, "performedBy"),
  });
  const [equip] = await db.select({ name: schema.equipment.name }).from(schema.equipment).where(eq(schema.equipment.id, equipmentId)).limit(1);
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "equipment_maintenance_logged",
    description: `${session.displayName} logged maintenance on ${equip?.name ?? "equipment"}: ${description}.`,
  });
  revalidatePath(`/resources/equipment`);
}

// --- Warehouses -----------------------------------------------------------

export async function createWarehouse(formData: FormData) {
  const session = await requireUser();
  const name = str(formData, "name") ?? "Unnamed Warehouse";
  await db.insert(schema.warehouses).values({
    name,
    location: str(formData, "location"),
    notes: str(formData, "notes"),
  });
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "warehouse_created",
    description: `${session.displayName} added warehouse: ${name}.`,
  });
  revalidatePath("/resources/warehouses");
  redirect("/resources/warehouses");
}

// --- Inventory --------------------------------------------------------

/** Shared by createInventoryItem and the new-inventory-type form: when the
 * farm has exactly one warehouse, every new item belongs to it automatically. */
async function resolveWarehouseId(formData: FormData): Promise<string | null> {
  const submitted = str(formData, "warehouseId");
  if (submitted) return submitted;
  const warehouses = await db.select({ id: schema.warehouses.id }).from(schema.warehouses);
  return warehouses.length === 1 ? warehouses[0].id : null;
}

/** Shared by createInventoryItem and createFeedType: both forms collect the
 * same inventory-item fields, they just differ in where they send you next
 * (and what gets logged) once the row exists. */
async function insertInventoryItemRow(formData: FormData, name: string, session: SessionPayload) {
  const initialQty = parseFloat(str(formData, "quantityAvailable") ?? "0") || 0;
  const initialUnitCost = str(formData, "initialUnitCost");
  const initialUnloadingCostStr = str(formData, "unloadingCost");
  const initialUnloadingCost =
    initialUnloadingCostStr && parseFloat(initialUnloadingCostStr) > 0 ? parseFloat(initialUnloadingCostStr) : null;
  // The unloading fee is a lump sum for the whole delivery, not a per-unit
  // price — spread across the quantity received so it folds into the same
  // per-unit weighted-average cost as the purchase price (see
  // applyInventoryAdjustment for the same math on a later restock), so
  // recipes price against the item's true landed cost.
  const unloadingPerUnit = initialUnloadingCost && initialQty > 0 ? initialUnloadingCost / initialQty : 0;
  const hasCost = initialQty > 0 && !!(initialUnitCost || unloadingPerUnit > 0);
  const effectiveUnitCost = hasCost ? (initialUnitCost ? parseFloat(initialUnitCost) : 0) + unloadingPerUnit : null;
  const unit = str(formData, "unit") ?? "kilograms";
  const [row] = await db
    .insert(schema.inventoryItems)
    .values({
      name,
      variety: str(formData, "variety"),
      category: str(formData, "category"),
      unit,
      quantityAvailable: str(formData, "quantityAvailable") ?? "0",
      estValuePerUnit: str(formData, "estValuePerUnit"),
      reorderThreshold: str(formData, "reorderThreshold"),
      warehouseId: await resolveWarehouseId(formData),
      // Starting fresh, so the "weighted average" is just what was paid
      // (plus any per-unit unloading cost) — no prior stock to weight
      // against.
      avgUnitCost: effectiveUnitCost !== null ? String(effectiveUnitCost) : null,
    })
    .returning();
  if (hasCost) {
    await db.insert(schema.inventoryTransactions).values({
      itemId: row.id,
      type: "add",
      amount: String(initialQty),
      resultingQuantity: String(initialQty),
      unitCost: initialUnitCost,
      unloadingCost: initialUnloadingCost !== null ? String(initialUnloadingCost) : null,
      notes: "Opening stock",
      createdByUserId: session.userId,
    });
    if (initialUnloadingCost) {
      await recordUnloadingCostExpense({
        amount: initialUnloadingCost,
        itemId: row.id,
        itemName: name,
        quantity: initialQty,
        unit,
        userId: session.userId,
        userName: session.displayName,
      });
    }
  }
  return row;
}

export async function createInventoryItem(formData: FormData) {
  const session = await requireUser();
  const name = str(formData, "name") ?? "Unnamed Item";
  const row = await insertInventoryItemRow(formData, name, session);
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "inventory_item_created",
    description: `${session.displayName} created a new inventory type: ${name}.`,
  });
  revalidatePath("/resources/inventory");
  redirect(`/resources/inventory/${row.id}`);
}

/** A "feed type" (see src/lib/feed-items.ts) is an inventory item that at
 * least one recipe produces — the Feed Types page is driven entirely off
 * that recipe link, not off anything stored on the item itself. So adding
 * a feed type has to do two things, same as every pre-existing feed type
 * already has: create its inventory line (identical to createInventoryItem
 * above), AND get it a first recipe — which is what actually makes it show
 * up on the Feed Types page. This sends the user straight into "New Recipe"
 * for the item it just created instead of back to the Inventory list, so
 * that second step isn't a separate thing to remember. */
export async function createFeedType(formData: FormData) {
  const session = await requireUser();
  const name = str(formData, "name") ?? "Unnamed Feed Type";
  const row = await insertInventoryItemRow(formData, name, session);
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "feed_type_created",
    description: `${session.displayName} added a new feed type: ${name}.`,
  });
  revalidatePath("/resources/inventory");
  revalidatePath("/resources/feed-types");
  redirect(`/resources/inventory/${row.id}/recipes/new`);
}

const INVENTORY_ITEM_FIELD_LABELS = {
  name: "name",
  variety: "variety",
  category: "category",
  unit: "unit",
  estValuePerUnit: "est. value per unit",
  reorderThreshold: "reorder threshold",
  warehouseId: "warehouse",
} as const;

/** Edits an existing item's identifying/reference details (name, variety,
 * category, unit, reorder threshold, est. value, warehouse). Deliberately
 * does NOT touch quantityAvailable or avgUnitCost — those are only ever
 * changed through a stock receipt/adjustment so the cost-tracking history
 * stays trustworthy. */
export async function updateInventoryItem(id: string, formData: FormData) {
  const session = await requireUser();
  const [before] = await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, id)).limit(1);
  if (!before) return;

  const next = {
    name: str(formData, "name") ?? before.name,
    variety: str(formData, "variety"),
    category: str(formData, "category"),
    unit: str(formData, "unit") ?? before.unit,
    estValuePerUnit: str(formData, "estValuePerUnit"),
    reorderThreshold: str(formData, "reorderThreshold"),
    warehouseId: str(formData, "warehouseId"),
  };

  await db.update(schema.inventoryItems).set(next).where(eq(schema.inventoryItems.id, id));

  let warehouseNames: { before: string | null; after: string | null } | null = null;
  if (before.warehouseId !== next.warehouseId) {
    const ids = [before.warehouseId, next.warehouseId].filter((v): v is string => !!v);
    const rows = ids.length ? await db.select().from(schema.warehouses).where(inArray(schema.warehouses.id, ids)) : [];
    warehouseNames = {
      before: rows.find((w) => w.id === before.warehouseId)?.name ?? null,
      after: rows.find((w) => w.id === next.warehouseId)?.name ?? null,
    };
  }

  const changes = describeChanges(
    warehouseNames
      ? { ...before, warehouseId: warehouseNames.before }
      : before,
    warehouseNames ? { ...next, warehouseId: warehouseNames.after } : next,
    INVENTORY_ITEM_FIELD_LABELS
  );

  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "inventory_item_updated",
    description:
      changes.length > 0
        ? `${session.displayName} updated ${before.name}: ${changes.join(", ")}.`
        : `${session.displayName} updated ${before.name} (no changes detected).`,
  });

  revalidatePath("/resources/inventory");
  revalidatePath(`/resources/inventory/${id}`);
  redirect(`/resources/inventory/${id}`);
}

/** Lets the low-stock alert threshold be changed, or removed entirely,
 * right from the item's own page instead of only through the general Edit
 * form. An empty submission clears it to null, which the "low" check on
 * the Inventory list and dashboard banner already treats as "never alert
 * for this item" (same as how feed types are excluded, see getFeedItemIds
 * in src/lib/feed-items.ts) — no other code needed to change for removal
 * to take effect. Doesn't redirect, so the user stays on the item page. */
export async function updateReorderThreshold(id: string, formData: FormData) {
  const session = await requireUser();
  const [before] = await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, id)).limit(1);
  if (!before) return;

  const next = str(formData, "reorderThreshold");
  if (next === before.reorderThreshold) {
    revalidatePath(`/resources/inventory/${id}`);
    return;
  }

  await db.update(schema.inventoryItems).set({ reorderThreshold: next }).where(eq(schema.inventoryItems.id, id));

  const beforeLabel = before.reorderThreshold ? `${before.reorderThreshold} ${before.unit}` : "no alert";
  const afterLabel = next ? `${next} ${before.unit}` : "no alert (removed)";

  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "inventory_alert_threshold_updated",
    description: `${session.displayName} changed the low-stock alert for ${before.name}: ${beforeLabel} -> ${afterLabel}.`,
  });

  revalidatePath("/resources/inventory");
  revalidatePath(`/resources/inventory/${id}`);
  revalidatePath("/dashboard");
}

/** Admin-only: permanently removes an inventory item and its transaction
 * history. Refuses (redirects back with an error flag) when the item is
 * used as an ingredient in any recipe, since that reference is enforced at
 * the database level (deleting it would either fail or silently break the
 * recipe) — the item has to be removed from those recipes first. */
export async function deleteInventoryItem(id: string) {
  const session = await requireAdmin();
  const [item] = await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, id)).limit(1);
  if (!item) redirect("/resources/inventory");

  const [usedAsIngredient] = await db
    .select({ id: schema.inventoryRecipeIngredients.id })
    .from(schema.inventoryRecipeIngredients)
    .where(eq(schema.inventoryRecipeIngredients.ingredientItemId, id))
    .limit(1);
  if (usedAsIngredient) {
    redirect(`/resources/inventory/${id}?error=used-in-recipe`);
  }

  await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, id));

  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "inventory_item_deleted",
    description: `${session.displayName} deleted inventory item: ${item.name}.`,
  });

  revalidatePath("/resources/inventory");
  revalidatePath("/dashboard");
  redirect("/resources/inventory");
}

/** Moving weighted-average cost: only receipts (with a price paid) shift the
 * average — consumption/removal never changes an item's cost basis. */
function weightedAverageCost(
  currentQty: number,
  currentAvgCost: number | null,
  addedQty: number,
  addedUnitCost: number
): number {
  if (currentAvgCost === null || currentQty <= 0) return addedUnitCost;
  const totalQty = currentQty + addedQty;
  if (totalQty <= 0) return addedUnitCost;
  return (currentQty * currentAvgCost + addedQty * addedUnitCost) / totalQty;
}

/** Core add/remove/set-exact/used-internally/sold logic shared by the
 * per-item "Adjust Stock" form and the dashboard's "Add Inventory" quick
 * action (quickAddInventory below). `unitCost` — price paid per unit — is
 * only meaningful (and only applied) when type === "add", since prices
 * fluctuate and we want a running weighted-average cost to price
 * recipes/feed against. `feeding_consume` and `sold` are both reductions
 * like "remove", but tagged separately so they read clearly in history:
 * feed drawn out to actually feed Kalo's own flock (feeding_consume) versus
 * feed sold to a buyer (sold) — `notes` doubles as the buyer's name for a
 * sold transaction. */
async function applyInventoryAdjustment(
  itemId: string,
  type: "add" | "remove" | "adjust" | "feeding_consume" | "sold",
  amount: number,
  notes: string | null,
  session: { userId: string; displayName: string },
  unitCost?: number | null,
  salePrice?: number | null,
  // Lump-sum unloading/offloading fee for this specific delivery (ETB, not
  // per-unit) — only meaningful on "add". Spread across `amount` and folded
  // into the weighted-average cost alongside unitCost, and raised as its
  // own Petty Cash expense in this same submission (see
  // recordUnloadingCostExpense) rather than needing a separate step.
  unloadingCost?: number | null,
) {
  const [item] = await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, itemId)).limit(1);
  if (!item) return null;

  const current = parseFloat(item.quantityAvailable);

  // Refuse outright rather than silently flooring at 0. A stock-reducing
  // adjustment that asks for more than is actually on hand is almost
  // always a data-entry mistake (wrong item, wrong unit, a typo in the
  // amount) — previously this clamped to 0 and recorded the full amount
  // as if it had all been consumed, which both understates what's really
  // missing and erases the discrepancy from the record instead of
  // surfacing it. Nothing is written — quantity, transaction row, and
  // activity log all stay untouched — and the user is sent back with the
  // exact numbers so they can fix the input instead of guessing why the
  // item is suddenly at 0.
  if ((type === "remove" || type === "feeding_consume" || type === "sold") && amount > current) {
    redirect(
      `/resources/inventory/${itemId}?error=insufficient-stock&requested=${amount}&available=${current}&adjType=${type}`
    );
  }

  let next = current;
  if (type === "add") next = current + amount;
  else if (type === "remove" || type === "feeding_consume" || type === "sold") next = Math.max(current - amount, 0);
  else next = amount;

  const hasUnloadingCost = type === "add" && typeof unloadingCost === "number" && unloadingCost > 0;
  const unloadingPerUnit = hasUnloadingCost && amount > 0 ? unloadingCost! / amount : 0;
  const hasCost = type === "add" && ((typeof unitCost === "number" && unitCost > 0) || unloadingPerUnit > 0);
  const effectiveUnitCost = (typeof unitCost === "number" && unitCost > 0 ? unitCost : 0) + unloadingPerUnit;
  const currentAvgCost = item.avgUnitCost ? parseFloat(item.avgUnitCost) : null;
  const newAvgCost = hasCost ? weightedAverageCost(current, currentAvgCost, amount, effectiveUnitCost) : currentAvgCost;

  await db
    .update(schema.inventoryItems)
    .set({ quantityAvailable: String(next), ...(hasCost ? { avgUnitCost: String(newAvgCost) } : {}) })
    .where(eq(schema.inventoryItems.id, itemId));

  await db.insert(schema.inventoryTransactions).values({
    itemId,
    type,
    amount: String(amount),
    resultingQuantity: String(next),
    unitCost: typeof unitCost === "number" && unitCost > 0 ? String(unitCost) : null,
    unloadingCost: hasUnloadingCost ? String(unloadingCost) : null,
    notes,
    createdByUserId: session.userId,
  });

  if (hasUnloadingCost) {
    await recordUnloadingCostExpense({
      amount: unloadingCost!,
      itemId,
      itemName: item.name,
      quantity: amount,
      unit: item.unit,
      userId: session.userId,
      userName: session.displayName,
    });
  }

  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: type === "feeding_consume" ? "feed_used_internally" : type === "sold" ? "feed_sold" : "inventory_adjusted",
    description:
      type === "adjust"
        ? `${session.displayName} set ${item.name} to ${next} ${item.unit}.`
        : type === "feeding_consume"
          ? `${session.displayName} used ${amount} ${item.unit} of ${item.name} internally for ${
              animalGroupForFeed(item.name) ?? "Kalo's own flock"
            } (now ${next} ${item.unit}).`
          : type === "sold"
            ? `${session.displayName} sold ${amount} ${item.unit} of ${item.name}${notes ? ` to ${notes}` : ""}${
                salePrice ? ` at ETB ${salePrice}/quintal (total ETB ${round2((amount / KG_PER_QUINTAL) * salePrice)})` : ""
              } (now ${next} ${item.unit}).`
            : `${session.displayName} ${type === "add" ? "added" : "removed"} ${amount} ${item.unit} ${
                type === "add" ? "to" : "from"
              } ${item.name} (now ${next} ${item.unit})${
                hasCost
                  ? ` at ETB ${round2(effectiveUnitCost)}/${item.unit} landed cost${
                      hasUnloadingCost
                        ? ` (ETB ${unitCost ?? 0}/${item.unit} paid + ETB ${round2(unloadingPerUnit)}/${item.unit} unloading)`
                        : ""
                    }`
                  : ""
              }.`,
  });

  return item;
}

/** Soft duplicate guard for stock receipts ("add"). Returns a warning to show
 * the user, or null when it is fine to save (no match, or already confirmed).
 * When the user confirmed over a real match, the override is written to the
 * Activity Log so it can be audited later. */
async function checkStockAddDuplicate(
  itemId: string,
  amount: number,
  unitCost: number | null,
  formData: FormData,
  session: { userId: string; displayName: string },
): Promise<string | null> {
  const [item] = await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, itemId)).limit(1);
  if (!item) return null;
  const warning = await findDuplicateStockAdd({
    itemId,
    itemName: item.name,
    amount,
    // Costs of 0 or blank are stored as null (see applyInventoryAdjustment).
    unitCost: unitCost !== null && unitCost > 0 ? unitCost : null,
  });
  if (!warning) return null;
  if (!isConfirmed(formData)) return warning;
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "duplicate_override",
    description: `${session.displayName} saved ${amount} ${item.unit} of ${item.name} anyway after a duplicate-entry warning.`,
  });
  return null;
}

export async function adjustInventory(
  itemId: string,
  _prev: DuplicateState,
  formData: FormData,
): Promise<DuplicateState> {
  const session = await requireUser();
  const type = (str(formData, "type") as "add" | "remove" | "adjust" | "feeding_consume" | "sold") ?? "add";
  let amount = parseFloat(str(formData, "amount") ?? "0");
  const unitCost = str(formData, "unitCost");
  const cost = unitCost ? parseFloat(unitCost) : null;
  const unloadingCostStr = str(formData, "unloadingCost");
  const unloadingCost = unloadingCostStr ? parseFloat(unloadingCostStr) : null;
  // Sales (and internal use) can be typed in quintals or kg. Stock is kept in kg.
  const typedAmount = amount;
  const amountUnit: "quintal" | "kg" = str(formData, "amountUnit") === "quintal" ? "quintal" : "kg";

  if (type === "add") {
    const warning = await checkStockAddDuplicate(itemId, amount, cost, formData, session);
    if (warning) return { duplicate: warning };
  }

  let notes = str(formData, "notes");

  // Every sale needs a selling price per unit, so revenue can be attributed
  // to the feed that was sold. (Sales logged before this was added only have
  // quantity.)
  let salePrice: number | null = null;
  if (type === "sold") {
    const priceRaw = str(formData, "salePrice");
    salePrice = priceRaw ? parseFloat(priceRaw) : null;
    if (salePrice === null || !Number.isFinite(salePrice) || salePrice <= 0) {
      return { error: "Enter the selling price per unit to record a sale." };
    }
    if (!(amount > 0)) return { error: "Enter the amount sold." };
  }

  const [item] =
    type === "sold" || type === "feeding_consume"
      ? await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, itemId)).limit(1)
      : [];

  // Convert quintals to kg for feed items stocked in kilograms.
  const kgItem = !!item && /kilogram|^kgs?$/i.test(item.unit);
  // The selling price can be typed per kg (default) or per quintal. It is
  // stored and compared per quintal.
  const priceUnit: "quintal" | "kg" = str(formData, "priceUnit") === "quintal" ? "quintal" : "kg";
  const typedPrice = salePrice ?? 0;
  if (type === "sold" && kgItem && salePrice !== null && priceUnit === "kg") {
    salePrice = round2(salePrice * KG_PER_QUINTAL);
  }
  if ((type === "sold" || type === "feeding_consume") && kgItem && amountUnit === "quintal") {
    amount = round2(typedAmount * KG_PER_QUINTAL);
  }

  // Soft guardrails for kg vs quintal mix-ups (price and quantity).
  if ((type === "sold" || type === "feeding_consume") && kgItem && !isConfirmed(formData)) {
    let unitWarning: string | null = null;
    if (type === "sold" && salePrice !== null) {
      unitWarning = await checkSaleUnits({ itemId, typedAmount, unit: amountUnit,
        pricePerQuintal: salePrice,
        typedPrice,
        priceUnit: kgItem ? priceUnit : "quintal",
      });
    } else if (amountUnit === "kg") {
      unitWarning = checkSmallKgQuantity(typedAmount);
    }
    if (unitWarning) return { unitCheck: unitWarning };
  }
  if ((type === "sold" || type === "feeding_consume") && kgItem && isConfirmed(formData) && item) {
    await logActivity({
      userId: session.userId,
      userName: session.displayName,
      action: "unit_check_override",
      description: `${session.displayName} saved ${typedAmount} ${amountUnit} of ${item.name} (${type})${
        salePrice ? ` at ETB ${salePrice}/quintal` : ""
      } anyway after a unit warning.`,
    });
  }

  // Internal use is attributed to the animal group the feed is made for
  // (Trust Bovans Browns or Cows), so use by animal type can be read back.
  if (type === "feeding_consume" && item) {
    const group = animalGroupForFeed(item.name);
    const extra = notes && !/^kalo farms?$/i.test(notes) ? ` - ${notes}` : "";
    notes = `Kalo farm${group ? ` (${group})` : ""}${extra}`;
  }

  await applyInventoryAdjustment(itemId, type, amount, notes, session, cost, salePrice, unloadingCost);

  // Book the sale as income, linked to the feed item and filed under the
  // matching Accounting category. Only runs after the stock deduction
  // succeeded (an insufficient-stock error redirects before this point).
  if (type === "sold" && item && salePrice !== null) {
    const total = round2((amount / KG_PER_QUINTAL) * salePrice);
    const categoryName = salesCategoryNameForFeed(item.name);
    const [category] = categoryName
      ? await db
          .select({ id: schema.accountingCategories.id })
          .from(schema.accountingCategories)
          .where(ilike(schema.accountingCategories.name, categoryName))
          .limit(1)
      : [];
    await db.insert(schema.transactions).values({
      date: new Date().toISOString().slice(0, 10),
      categoryId: category?.id ?? null,
      type: "income",
      amount: String(total),
      description: `Feed sale: ${amount} ${item.unit} (${round2(amount / KG_PER_QUINTAL)} quintal) ${item.name}${notes ? ` to ${notes}` : ""} at ETB ${salePrice}/quintal`,
      relatedInventoryItemId: itemId,
      createdByUserId: session.userId,
    });
    revalidatePath("/accounting/transactions");
    revalidatePath("/dashboard");
  }

  revalidatePath(`/resources/inventory/${itemId}`);
  revalidatePath("/resources/inventory");
  return null;
}

/** Replays an item's full transaction history in chronological order to
 * recompute its weighted-average cost from scratch. Needed because the
 * average is a *moving* average (each receipt reweights against whatever
 * quantity was on hand at that moment) — so correcting one historical
 * batch's price can't just nudge the current avgUnitCost, it has to replay
 * forward from there. Quantity itself is never touched here (it's already
 * live/correct); only the cost basis is recalculated. */
async function recomputeAvgUnitCost(itemId: string): Promise<void> {
  const txns = await db
    .select()
    .from(schema.inventoryTransactions)
    .where(eq(schema.inventoryTransactions.itemId, itemId))
    .orderBy(asc(schema.inventoryTransactions.date), asc(schema.inventoryTransactions.createdAt));

  let qty = 0;
  let avgCost: number | null = null;

  for (const t of txns) {
    const amount = parseFloat(t.amount);
    if (t.type === "add" || t.type === "recipe_produce") {
      // Fold any per-receipt unloading cost back into a per-unit figure
      // (see applyInventoryAdjustment) so a replay after a later price
      // correction keeps reflecting the item's true landed cost, not just
      // what was paid to the supplier.
      const unloadingPerUnit = t.unloadingCost && amount > 0 ? parseFloat(t.unloadingCost) / amount : 0;
      if (t.unitCost || unloadingPerUnit > 0) {
        const effective = (t.unitCost ? parseFloat(t.unitCost) : 0) + unloadingPerUnit;
        avgCost = weightedAverageCost(qty, avgCost, amount, effective);
      }
      qty += amount;
    } else if (t.type === "adjust") {
      qty = amount;
    } else {
      // remove, recipe_consume, feeding_consume, sold — quantity down, cost basis unchanged.
      qty = Math.max(qty - amount, 0);
    }
  }

  await db
    .update(schema.inventoryItems)
    .set({ avgUnitCost: avgCost !== null ? String(avgCost) : null })
    .where(eq(schema.inventoryItems.id, itemId));
}

/** Sets, or corrects, the price paid on a specific past cost-bearing batch,
 * so a receipt that was logged with no price (or a wrong one) isn't stuck
 * that way. Applies to "add" (a purchased receipt) and "recipe_produce" (a
 * made batch of feed, priced from its ingredients when it was made) —
 * the only two transaction types recomputeAvgUnitCost below treats as
 * cost-bearing. Every other type (remove, adjust, recipe_consume,
 * feeding_consume, sold) is a quantity-only event by design and never
 * carries a unit cost — see weightedAverageCost's doc comment. After
 * saving, the item's avgUnitCost is fully recalculated from its
 * transaction history, since the weighted average is calculated from
 * these and a single wrong or missing batch would otherwise skew it (or
 * any receipt added after it) permanently. */
export async function updateTransactionCost(transactionId: string, itemId: string, formData: FormData) {
  const session = await requireUser();
  const unitCostStr = str(formData, "unitCost");
  if (!unitCostStr) {
    revalidatePath(`/resources/inventory/${itemId}`);
    return;
  }

  const [txn] = await db
    .select()
    .from(schema.inventoryTransactions)
    .where(eq(schema.inventoryTransactions.id, transactionId))
    .limit(1);
  if (!txn || txn.itemId !== itemId || (txn.type !== "add" && txn.type !== "recipe_produce")) {
    revalidatePath(`/resources/inventory/${itemId}`);
    return;
  }

  const oldCost = txn.unitCost;
  await db
    .update(schema.inventoryTransactions)
    .set({ unitCost: unitCostStr })
    .where(eq(schema.inventoryTransactions.id, transactionId));
  await recomputeAvgUnitCost(itemId);

  const [item] = await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, itemId)).limit(1);
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "inventory_batch_price_corrected",
    description: `${session.displayName} corrected a batch price for ${item?.name ?? "an item"}: ETB ${
      oldCost ?? "(none)"
    } -> ETB ${unitCostStr}/${item?.unit ?? "unit"} (weighted-average cost recalculated).`,
  });

  revalidatePath(`/resources/inventory/${itemId}`);
  revalidatePath("/resources/inventory");
}

/** Puts a cost basis on an item's CURRENT on-hand stock when it has none at
 * all yet — mainly the farm's original 24 inventory items, which were
 * imported from the old Farmbrite system with a quantity already on hand
 * but no transaction history and no price (cost tracking didn't exist
 * until Batch 4), so their Avg. Cost has read "—" ever since no matter
 * what gets typed into "Adjust Stock", since a price there is only ever
 * applied when Action is "Add" (adding MORE stock) — there was simply no
 * control that could price stock that was already on the books.
 *
 * Unlike a real "Add", this does NOT change the quantity on hand (it's
 * already correct) — it records a backdated "add" transaction for the
 * full existing quantity at the given price, so recomputeAvgUnitCost's
 * chronological replay sees a normal opening receipt (qty goes 0 -> this
 * amount, exactly matching what's already on the books) and the item
 * gets a real, editable transaction row instead of silently having none.
 * From then on it shows up in Recent Transactions and its price can be
 * corrected the same "Wrong price? Edit this batch" way as any other
 * receipt — this is a one-time bridge, not a second permanent control.
 *
 * Guarded to only run once: if the item already has an avgUnitCost (a
 * real cost basis already exists, from this or a normal receipt), this
 * quietly does nothing — correcting an existing price is what the
 * per-batch edit above is for, not this. */
export async function setOpeningCost(itemId: string, formData: FormData) {
  const session = await requireUser();
  const [item] = await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, itemId)).limit(1);
  if (!item || item.avgUnitCost) return;

  const unitCostStr = str(formData, "unitCost");
  const unitCost = unitCostStr ? parseFloat(unitCostStr) : null;
  if (!unitCost || unitCost <= 0) return;

  const qty = parseFloat(item.quantityAvailable);

  await db
    .update(schema.inventoryItems)
    .set({ avgUnitCost: String(unitCost) })
    .where(eq(schema.inventoryItems.id, itemId));

  await db.insert(schema.inventoryTransactions).values({
    itemId,
    type: "add",
    amount: String(qty),
    resultingQuantity: String(qty),
    unitCost: String(unitCost),
    notes: "Opening price set for existing stock",
    createdByUserId: session.userId,
  });

  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "inventory_opening_cost_set",
    description: `${session.displayName} set an opening price for ${item.name}'s existing ${qty} ${item.unit}: ETB ${unitCost}/${item.unit} (average cost established).`,
  });

  revalidatePath(`/resources/inventory/${itemId}`);
  revalidatePath("/resources/inventory");
  revalidatePath("/dashboard");
}

/** "Add Inventory" from the dashboard: restock an EXISTING item only — picked
 * from a dropdown, never free text — since new item types are only created
 * from the Inventory section itself (see createInventoryItem above). */
export async function quickAddInventory(_prev: DuplicateState, formData: FormData): Promise<DuplicateState> {
  const session = await requireUser();
  const itemId = str(formData, "itemId");
  if (!itemId) redirect("/resources/inventory/receive");

  const amount = parseFloat(str(formData, "amount") ?? "0");
  const unitCost = str(formData, "unitCost");
  const cost = unitCost ? parseFloat(unitCost) : null;
  const unloadingCostStr = str(formData, "unloadingCost");
  const unloadingCost = unloadingCostStr ? parseFloat(unloadingCostStr) : null;

  const warning = await checkStockAddDuplicate(itemId, amount, cost, formData, session);
  if (warning) return { duplicate: warning };

  await applyInventoryAdjustment(itemId, "add", amount, str(formData, "notes"), session, cost, null, unloadingCost);

  revalidatePath("/resources/inventory");
  revalidatePath("/dashboard");
  redirect("/dashboard");
}

// --- Recipes ------------------------------------------------------------

export async function createRecipe(itemId: string, formData: FormData) {
  const session = await requireUser();
  const recipeName = str(formData, "name") ?? "Unnamed Recipe";

  const [recipe] = await db
    .insert(schema.inventoryRecipes)
    .values({
      name: recipeName,
      producesItemId: itemId,
      recipeMakesAmount: str(formData, "recipeMakesAmount") ?? "1",
      recipeMakesUnit: str(formData, "recipeMakesUnit") ?? "kilograms",
      instructions: str(formData, "instructions"),
    })
    .returning();

  const ingredientIds = formData.getAll("ingredientItemId") as string[];
  const ingredientAmounts = formData.getAll("ingredientAmount") as string[];
  const ingredientUnits = formData.getAll("ingredientUnit") as string[];

  for (let i = 0; i < ingredientIds.length; i++) {
    if (!ingredientIds[i]) continue;
    await db.insert(schema.inventoryRecipeIngredients).values({
      recipeId: recipe.id,
      ingredientItemId: ingredientIds[i],
      amount: ingredientAmounts[i] || "0",
      unit: ingredientUnits[i] || "kilograms",
    });
  }

  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "recipe_created",
    description: `${session.displayName} created a new recipe: ${recipeName}.`,
  });

  revalidatePath(`/resources/inventory/${itemId}/recipes`);
  redirect(`/resources/inventory/${itemId}/recipes`);
}

/** Replaces an existing recipe's name/makes-amount/instructions and its
 * whole ingredient list — same insert shape createRecipe uses, just against
 * a row that already exists. Never touches past transaction history: a
 * batch already made recorded its own exact consumed/produced amounts at
 * the time, so editing a formula only changes what a *future* "Make
 * Recipe" run does, never what already happened. */
export async function updateRecipe(itemId: string, recipeId: string, formData: FormData) {
  const session = await requireUser();
  const recipeName = str(formData, "name") ?? "Unnamed Recipe";

  await db
    .update(schema.inventoryRecipes)
    .set({
      name: recipeName,
      recipeMakesAmount: str(formData, "recipeMakesAmount") ?? "1",
      recipeMakesUnit: str(formData, "recipeMakesUnit") ?? "kilograms",
      instructions: str(formData, "instructions"),
    })
    .where(eq(schema.inventoryRecipes.id, recipeId));

  await db.delete(schema.inventoryRecipeIngredients).where(eq(schema.inventoryRecipeIngredients.recipeId, recipeId));

  const ingredientIds = formData.getAll("ingredientItemId") as string[];
  const ingredientAmounts = formData.getAll("ingredientAmount") as string[];
  const ingredientUnits = formData.getAll("ingredientUnit") as string[];

  for (let i = 0; i < ingredientIds.length; i++) {
    if (!ingredientIds[i]) continue;
    await db.insert(schema.inventoryRecipeIngredients).values({
      recipeId,
      ingredientItemId: ingredientIds[i],
      amount: ingredientAmounts[i] || "0",
      unit: ingredientUnits[i] || "kilograms",
    });
  }

  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "recipe_updated",
    description: `${session.displayName} updated the recipe: ${recipeName}.`,
  });

  revalidatePath(`/resources/inventory/${itemId}/recipes`);
  redirect(`/resources/inventory/${itemId}/recipes`);
}

/** Copies a recipe and all of its ingredients into a brand-new recipe, then
 * sends the user straight into editing the copy — the easy way to build a
 * new formula off an existing one (tweak a couple of ingredients, rename
 * it) without retyping everything from scratch, and without touching the
 * original recipe's own identity or batch-made history at all. Name
 * collisions are handled automatically: "<name> copy", then "<name> copy
 * 2", "<name> copy 3", etc., checked against this item's other recipes. */
export async function duplicateRecipe(itemId: string, recipeId: string) {
  const session = await requireUser();
  const [original] = await db.select().from(schema.inventoryRecipes).where(eq(schema.inventoryRecipes.id, recipeId)).limit(1);
  if (!original) redirect(`/resources/inventory/${itemId}/recipes`);

  const siblings = await db
    .select({ name: schema.inventoryRecipes.name })
    .from(schema.inventoryRecipes)
    .where(eq(schema.inventoryRecipes.producesItemId, original.producesItemId));
  const existingNames = new Set(siblings.map((s) => s.name));

  let newName = `${original.name} copy`;
  let n = 2;
  while (existingNames.has(newName)) {
    newName = `${original.name} copy ${n}`;
    n++;
  }

  const [copy] = await db
    .insert(schema.inventoryRecipes)
    .values({
      name: newName,
      producesItemId: original.producesItemId,
      recipeMakesAmount: original.recipeMakesAmount,
      recipeMakesUnit: original.recipeMakesUnit,
      instructions: original.instructions,
    })
    .returning();

  const ingredients = await db
    .select()
    .from(schema.inventoryRecipeIngredients)
    .where(eq(schema.inventoryRecipeIngredients.recipeId, recipeId));
  for (const ing of ingredients) {
    await db.insert(schema.inventoryRecipeIngredients).values({
      recipeId: copy.id,
      ingredientItemId: ing.ingredientItemId,
      amount: ing.amount,
      unit: ing.unit,
    });
  }

  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "recipe_duplicated",
    description: `${session.displayName} duplicated the recipe "${original.name}" into "${newName}".`,
  });

  revalidatePath(`/resources/inventory/${itemId}/recipes`);
  redirect(`/resources/inventory/${itemId}/recipes/${copy.id}/edit`);
}

/** Admin-only: retires a recipe instead of deleting it. A recipe is never
 * actually removed from the database — its past batches (and the
 * recipe_id-linked transaction rows pointing at it) have to stay queryable
 * forever for the "N batches made" trail to mean anything, which a hard
 * delete would break. Archiving just hides it from the normal Recipes list
 * and blocks "Make Recipe" on it going forward (see makeRecipe's own
 * check); an admin can still see it (with a badge) and Unarchive it. */
export async function archiveRecipe(itemId: string, recipeId: string) {
  const session = await requireAdmin();
  const [recipe] = await db.select().from(schema.inventoryRecipes).where(eq(schema.inventoryRecipes.id, recipeId)).limit(1);
  if (!recipe) redirect(`/resources/inventory/${itemId}/recipes`);

  await db.update(schema.inventoryRecipes).set({ archived: true }).where(eq(schema.inventoryRecipes.id, recipeId));

  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "recipe_archived",
    description: `${session.displayName} archived the recipe: ${recipe.name} (its batch history is kept).`,
  });

  revalidatePath(`/resources/inventory/${itemId}/recipes`);
  redirect(`/resources/inventory/${itemId}/recipes`);
}

/** Admin-only: brings a previously archived recipe back into active use. */
export async function unarchiveRecipe(itemId: string, recipeId: string) {
  const session = await requireAdmin();
  const [recipe] = await db.select().from(schema.inventoryRecipes).where(eq(schema.inventoryRecipes.id, recipeId)).limit(1);
  if (!recipe) redirect(`/resources/inventory/${itemId}/recipes`);

  await db.update(schema.inventoryRecipes).set({ archived: false }).where(eq(schema.inventoryRecipes.id, recipeId));

  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "recipe_unarchived",
    description: `${session.displayName} unarchived the recipe: ${recipe.name}.`,
  });

  revalidatePath(`/resources/inventory/${itemId}/recipes`);
  redirect(`/resources/inventory/${itemId}/recipes`);
}

/** "Make Recipe": consumes ingredients, produces the output item. */
export async function makeRecipe(recipeId: string, formData: FormData) {
  const session = await requireUser();
  const batches = parseFloat(str(formData, "batches") ?? "1") || 1;

  const [recipe] = await db
    .select()
    .from(schema.inventoryRecipes)
    .where(eq(schema.inventoryRecipes.id, recipeId))
    .limit(1);
  if (!recipe) return;
  // An archived (retired) formula can't be run again — archiving is meant
  // to take a formula out of active use while keeping its past batches
  // queryable, not to leave it makeable anyway.
  if (recipe.archived) {
    redirect(`/resources/inventory/${recipe.producesItemId}/recipes?error=recipe-archived`);
  }

  const ingredients = await db
    .select()
    .from(schema.inventoryRecipeIngredients)
    .where(eq(schema.inventoryRecipeIngredients.recipeId, recipeId));

  // Load every ingredient's current stock BEFORE mutating anything, so we
  // can validate the whole batch up front. If any ingredient doesn't have
  // enough on hand, refuse the entire recipe run — no partial consumption,
  // no negative stock — and send the user back with the offending
  // ingredient's name so the exact error message can be rendered.
  const ingredientItems = await Promise.all(
    ingredients.map((ing) =>
      db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, ing.ingredientItemId)).limit(1).then((r) => r[0])
    )
  );

  for (let i = 0; i < ingredients.length; i++) {
    const item = ingredientItems[i];
    const ing = ingredients[i];
    if (!item) continue;
    const needed = parseFloat(ing.amount) * batches;
    if (parseFloat(item.quantityAvailable) < needed) {
      // Carry the actual numbers, not just the ingredient's name — "not
      // enough X" leaves the user guessing how much is actually missing
      // and has to go check the item page to find out. Showing need vs.
      // have right here is what stops them from just retrying the same
      // batch count and hitting this again.
      redirect(
        `/resources/inventory/${recipe.producesItemId}/recipes?error=insufficient-stock&ingredient=${encodeURIComponent(item.name)}&needed=${needed}&available=${item.quantityAvailable}&unit=${encodeURIComponent(item.unit)}`
      );
    }
  }

  // Direct raw-material cost of THIS batch, from each ingredient's current
  // weighted-average cost — rolled into the produced item's own cost below.
  // Only credited when EVERY ingredient has a known cost, so a partial sum
  // never silently understates the produced feed's cost basis.
  let batchIngredientCost = 0;
  let allIngredientCostsKnown = ingredients.length > 0;

  for (let i = 0; i < ingredients.length; i++) {
    const ing = ingredients[i];
    const item = ingredientItems[i];
    if (!item) {
      allIngredientCostsKnown = false;
      continue;
    }
    const consume = parseFloat(ing.amount) * batches;
    const next = Math.max(parseFloat(item.quantityAvailable) - consume, 0);
    await db
      .update(schema.inventoryItems)
      .set({ quantityAvailable: String(next) })
      .where(eq(schema.inventoryItems.id, item.id));
    await db.insert(schema.inventoryTransactions).values({
      itemId: item.id,
      type: "recipe_consume",
      amount: String(consume),
      resultingQuantity: String(next),
      notes: `Used in recipe: ${recipe.name}`,
      createdByUserId: session.userId,
      recipeId: recipe.id,
    });

    if (item.avgUnitCost) {
      batchIngredientCost += consume * parseFloat(item.avgUnitCost);
    } else {
      allIngredientCostsKnown = false;
    }
  }

  const [producedItem] = await db
    .select()
    .from(schema.inventoryItems)
    .where(eq(schema.inventoryItems.id, recipe.producesItemId))
    .limit(1);
  if (producedItem) {
    const produced = parseFloat(recipe.recipeMakesAmount) * batches;
    const next = parseFloat(producedItem.quantityAvailable) + produced;

    // Cost per unit produced, from this batch's ingredients — rolled into
    // the feed's own weighted-average cost so it carries a real cost basis
    // for pricing (only when every ingredient's cost was known).
    const currentAvgCost = producedItem.avgUnitCost ? parseFloat(producedItem.avgUnitCost) : null;
    const costPerUnitProduced = allIngredientCostsKnown && produced > 0 ? batchIngredientCost / produced : null;
    const newAvgCost =
      costPerUnitProduced !== null
        ? weightedAverageCost(parseFloat(producedItem.quantityAvailable), currentAvgCost, produced, costPerUnitProduced)
        : currentAvgCost;

    await db
      .update(schema.inventoryItems)
      .set({ quantityAvailable: String(next), ...(newAvgCost !== null ? { avgUnitCost: String(newAvgCost) } : {}) })
      .where(eq(schema.inventoryItems.id, producedItem.id));
    await db.insert(schema.inventoryTransactions).values({
      itemId: producedItem.id,
      type: "recipe_produce",
      amount: String(produced),
      resultingQuantity: String(next),
      unitCost: costPerUnitProduced !== null ? String(costPerUnitProduced) : null,
      notes: `Made via recipe: ${recipe.name}`,
      createdByUserId: session.userId,
      recipeId: recipe.id,
    });

    await logActivity({
      userId: session.userId,
      userName: session.displayName,
      action: "recipe_made",
      description: `${session.displayName} made ${batches} batch${batches !== 1 ? "es" : ""} of ${recipe.name} (+${produced} ${producedItem.unit} ${producedItem.name}${
        costPerUnitProduced !== null ? `, direct cost ETB ${costPerUnitProduced.toFixed(2)}/${producedItem.unit}` : ""
      }).`,
    });
  }

  revalidatePath(`/resources/inventory/${recipe.producesItemId}`);
  redirect(`/resources/inventory/${recipe.producesItemId}`);
}
