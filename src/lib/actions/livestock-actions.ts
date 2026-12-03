"use server";

import { db, schema } from "@/db";
import { eq, sql, and, desc, ilike } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser, requireAdmin } from "@/lib/auth";
import { logActivity, describeChanges } from "@/lib/activity-log";
import { findDuplicateHarvest, isConfirmed, type DuplicateState } from "@/lib/duplicate-check";

function str(fd: FormData, key: string): string | null {
  const v = fd.get(key);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}
function num(fd: FormData, key: string): string | null {
  const v = str(fd, key);
  return v;
}

export async function createLivestock(formData: FormData) {
  const session = await requireUser();
  const nameOrLabel = str(formData, "nameOrLabel") ?? "Unnamed";

  const [row] = await db
    .insert(schema.livestock)
    .values({
      nameOrLabel,
      internalId: str(formData, "internalId"),
      animalType: str(formData, "animalType") ?? "Other",
      breed: str(formData, "breed"),
      tagNumber: str(formData, "tagNumber"),
      gender: str(formData, "gender"),
      numberInSet: Number(str(formData, "numberInSet") ?? "1") || 1,
      status: (str(formData, "status") as "active" | "sold" | "deceased" | "archived") ?? "active",
      locationPaddock: str(formData, "locationPaddock"),
      methodAcquired: str(formData, "methodAcquired") as "purchased" | "born_on_farm" | "gifted" | "other" | null,
      purchaseDate: str(formData, "purchaseDate"),
      birthDate: str(formData, "birthDate"),
      estimatedBreakEven: num(formData, "estimatedBreakEven"),
      notes: str(formData, "notes"),
    })
    .returning();

  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "livestock_created",
    description: `${session.displayName} added ${nameOrLabel} to livestock.`,
  });

  revalidatePath("/livestock/animals");
  redirect(`/livestock/animals/${row.id}`);
}

const LIVESTOCK_FIELD_LABELS = {
  nameOrLabel: "name",
  internalId: "internal ID",
  animalType: "animal type",
  breed: "breed",
  tagNumber: "tag number",
  gender: "gender",
  numberInSet: "number in set",
  status: "status",
  locationPaddock: "location/paddock",
  methodAcquired: "method acquired",
  purchaseDate: "purchase date",
  birthDate: "birth date",
  estimatedBreakEven: "estimated break-even",
  notes: "notes",
} as const;

export async function updateLivestock(id: string, formData: FormData) {
  const session = await requireUser();

  const [before] = await db.select().from(schema.livestock).where(eq(schema.livestock.id, id)).limit(1);

  const next = {
    nameOrLabel: str(formData, "nameOrLabel") ?? "Unnamed",
    internalId: str(formData, "internalId"),
    animalType: str(formData, "animalType") ?? "Other",
    breed: str(formData, "breed"),
    tagNumber: str(formData, "tagNumber"),
    gender: str(formData, "gender"),
    numberInSet: Number(str(formData, "numberInSet") ?? "1") || 1,
    status: (str(formData, "status") as "active" | "sold" | "deceased" | "archived") ?? "active",
    locationPaddock: str(formData, "locationPaddock"),
    methodAcquired: str(formData, "methodAcquired") as "purchased" | "born_on_farm" | "gifted" | "other" | null,
    purchaseDate: str(formData, "purchaseDate"),
    birthDate: str(formData, "birthDate"),
    estimatedBreakEven: num(formData, "estimatedBreakEven"),
    notes: str(formData, "notes"),
  };

  await db
    .update(schema.livestock)
    .set({ ...next, updatedAt: new Date() })
    .where(eq(schema.livestock.id, id));

  const changes = describeChanges(before, next, LIVESTOCK_FIELD_LABELS);
  const label = before?.nameOrLabel ?? next.nameOrLabel;
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "livestock_updated",
    description:
      changes.length > 0
        ? `${session.displayName} updated ${label}: ${changes.join(", ")}.`
        : `${session.displayName} updated ${label} (no changes detected).`,
  });

  revalidatePath("/livestock/animals");
  revalidatePath(`/livestock/animals/${id}`);
  redirect(`/livestock/animals/${id}`);
}

export async function deleteLivestock(id: string) {
  const session = await requireUser();
  const [row] = await db.select().from(schema.livestock).where(eq(schema.livestock.id, id)).limit(1);
  await db.delete(schema.livestock).where(eq(schema.livestock.id, id));
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "livestock_deleted",
    description: `${session.displayName} removed ${row?.nameOrLabel ?? "a livestock record"}.`,
  });
  revalidatePath("/livestock/animals");
  redirect("/livestock/animals");
}

/** Admin-only: hides an animal that's no longer available (sold, deceased,
 * or otherwise out of active use) from everyone except admins — reuses the
 * existing "archived" status value, which already meant exactly this but
 * wasn't wired to any visibility filtering until now. Nothing is deleted;
 * admins still see the full record and history for future reference. */
export async function hideLivestock(id: string) {
  const session = await requireAdmin();
  const [row] = await db.select().from(schema.livestock).where(eq(schema.livestock.id, id)).limit(1);
  if (!row) redirect("/livestock/animals");

  await db.update(schema.livestock).set({ status: "archived", updatedAt: new Date() }).where(eq(schema.livestock.id, id));
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "livestock_hidden",
    description: `${session.displayName} hid ${row.nameOrLabel} from non-admin users (all data preserved).`,
  });
  revalidatePath("/livestock/animals");
  revalidatePath(`/livestock/animals/${id}`);
  redirect("/livestock/animals");
}

/** Admin-only: reverses hideLivestock, restoring the animal to "active" and
 * making it visible to everyone again. */
export async function unhideLivestock(id: string) {
  const session = await requireAdmin();
  const [row] = await db.select().from(schema.livestock).where(eq(schema.livestock.id, id)).limit(1);
  if (!row) redirect("/livestock/animals");

  await db.update(schema.livestock).set({ status: "active", updatedAt: new Date() }).where(eq(schema.livestock.id, id));
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "livestock_unhidden",
    description: `${session.displayName} unhid ${row.nameOrLabel} — visible to everyone again.`,
  });
  revalidatePath("/livestock/animals");
  revalidatePath(`/livestock/animals/${id}`);
  redirect(`/livestock/animals/${id}`);
}

/** The single shared inventory item eggs are tracked as ("Eggs", tracked in
 * units/pieces). Broken eggs are waste, not sellable stock, so they're
 * excluded from what gets credited on harvest or debited on sale. */
async function getEggInventoryItem() {
  const [item] = await db.select().from(schema.inventoryItems).where(ilike(schema.inventoryItems.name, "Eggs")).limit(1);
  return item ?? null;
}

async function creditEggInventory(regularEggs: number, oversizedEggs: number, userId: string, note: string) {
  const sellable = regularEggs + oversizedEggs;
  if (sellable <= 0) return;
  const eggItem = await getEggInventoryItem();
  if (!eggItem) return;

  const next = parseFloat(eggItem.quantityAvailable) + sellable;
  await db.update(schema.inventoryItems).set({ quantityAvailable: String(next) }).where(eq(schema.inventoryItems.id, eggItem.id));
  await db.insert(schema.inventoryTransactions).values({
    itemId: eggItem.id,
    type: "add",
    amount: String(sellable),
    resultingQuantity: String(next),
    notes: note,
    createdByUserId: userId,
  });
}

export async function recordActivity(
  livestockId: string,
  _prev: DuplicateState,
  formData: FormData,
): Promise<DuplicateState> {
  return recordActivityCore(livestockId, formData, `/livestock/animals/${livestockId}#record-activity`);
}

async function recordActivityCore(
  livestockId: string,
  formData: FormData,
  redirectTo: string,
): Promise<DuplicateState> {
  const session = await requireUser();
  const type = str(formData, "type") as
    | "change_count"
    | "harvest"
    | "weight"
    | "treatment"
    | "feeding"
    | "wellness"
    | "birth"
    | "note";

  const deceasedCount = num(formData, "deceasedCount");
  const newSetCount = num(formData, "newSetCount");

  // Fetched up front (not just after the insert) so egg counts can never be
  // attributed to a non-chicken animal, however they arrive in formData —
  // the form only ever sends them for a Chicken, but this keeps the server
  // itself from mixing an egg harvest into a cow/other animal's yield.
  const [animal] = await db.select().from(schema.livestock).where(eq(schema.livestock.id, livestockId)).limit(1);
  const isChickenAnimal = animal?.animalType === "Chicken";
  const label = animal?.nameOrLabel ?? "livestock";

  // Eggs are whole numbers only — round away any decimal that slips through
  // (the form's own step="1" already blocks typing one) rather than reject
  // the submission outright, since a rounded count is still a useful tally.
  const regularEggs = isChickenAnimal ? Math.round(Number(num(formData, "regularEggs") ?? "0") || 0) : 0;
  const oversizedEggs = isChickenAnimal ? Math.round(Number(num(formData, "oversizedEggs") ?? "0") || 0) : 0;
  const brokenEggs = isChickenAnimal ? Math.round(Number(num(formData, "brokenEggs") ?? "0") || 0) : 0;
  const hasEggBreakdown = regularEggs > 0 || oversizedEggs > 0 || brokenEggs > 0;
  const totalEggs = regularEggs + oversizedEggs + brokenEggs;

  // Duplicate-entry guard (soft): a harvest with the same figures for the
  // same animal/batch and date already exists. The form shows a warning with
  // "Save anyway"; confirming re-submits with confirmDuplicate=1.
  const confirmedDuplicate = isConfirmed(formData);
  let overrodeDuplicate = false;
  if (type === "harvest") {
    const yieldAmountRaw = num(formData, "yieldAmount");
    if (hasEggBreakdown || (yieldAmountRaw !== null && Number(yieldAmountRaw) > 0)) {
      const warning = await findDuplicateHarvest({
        livestockId,
        date: str(formData, "date") ?? new Date().toISOString().slice(0, 10),
        yieldAmount: hasEggBreakdown ? String(totalEggs) : yieldAmountRaw,
        yieldUnit: hasEggBreakdown ? "eggs" : str(formData, "yieldUnit"),
        regularEggs: hasEggBreakdown ? regularEggs : null,
        oversizedEggs: hasEggBreakdown ? oversizedEggs : null,
        brokenEggs: hasEggBreakdown ? brokenEggs : null,
        label,
      });
      if (warning) {
        if (!confirmedDuplicate) return { duplicate: warning };
        overrodeDuplicate = true;
      }
    }
  }

  await db.insert(schema.livestockActivity).values({
    livestockId,
    date: str(formData, "date") ?? new Date().toISOString().slice(0, 10),
    type: type ?? "note",
    deceasedCount: deceasedCount ? Number(deceasedCount) : null,
    newSetCount: newSetCount ? Number(newSetCount) : null,
    regularEggs: hasEggBreakdown ? regularEggs : null,
    oversizedEggs: hasEggBreakdown ? oversizedEggs : null,
    brokenEggs: hasEggBreakdown ? brokenEggs : null,
    // Keep the generic yield fields in sync so existing summaries (dashboard,
    // reports) that read yieldAmount/yieldUnit keep working for egg harvests too.
    yieldAmount: hasEggBreakdown ? String(totalEggs) : num(formData, "yieldAmount"),
    yieldUnit: hasEggBreakdown ? "eggs" : str(formData, "yieldUnit"),
    feedAmount: num(formData, "feedAmount"),
    feedUnit: str(formData, "feedUnit"),
    weight: num(formData, "weight"),
    treatmentName: str(formData, "treatmentName"),
    withdrawalUntil: str(formData, "withdrawalUntil"),
    notes: str(formData, "notes"),
    createdByUserId: session.userId,
  });

  // Adjust the livestock record based on activity type.
  if (deceasedCount && Number(deceasedCount) > 0) {
    await db
      .update(schema.livestock)
      .set({ numberInSet: sql`GREATEST(${schema.livestock.numberInSet} - ${Number(deceasedCount)}, 0)` })
      .where(eq(schema.livestock.id, livestockId));
  }
  if (newSetCount) {
    await db
      .update(schema.livestock)
      .set({ numberInSet: Number(newSetCount) })
      .where(eq(schema.livestock.id, livestockId));
  }
  if (num(formData, "weight")) {
    await db
      .update(schema.livestock)
      .set({ lastWeight: num(formData, "weight") })
      .where(eq(schema.livestock.id, livestockId));
  }

  // Harvested eggs are credited to the shared Eggs inventory item by default
  // (broken eggs are waste, excluded). Sales debit it back — see sales-actions.ts.
  if (type === "harvest" && hasEggBreakdown) {
    await creditEggInventory(regularEggs, oversizedEggs, session.userId, `Harvested from ${label}`);
  }

  const descriptions: Record<string, string> = {
    harvest: hasEggBreakdown
      ? `${session.displayName} logged a harvest for ${label}: ${regularEggs} regular, ${oversizedEggs} oversized, ${brokenEggs} broken eggs.`
      : `${session.displayName} logged a harvest for ${label}${totalEggs || num(formData, "yieldAmount") ? `: ${num(formData, "yieldAmount") ?? totalEggs} ${str(formData, "yieldUnit") ?? ""}`.trimEnd() : ""}.`,
    change_count: `${session.displayName} recorded ${deceasedCount ?? 0} deceased for ${label}.`,
    weight: `${session.displayName} recorded a weigh-in for ${label}${num(formData, "weight") ? ` (${num(formData, "weight")} kg)` : ""}.`,
    treatment: `${session.displayName} recorded a treatment for ${label}${str(formData, "treatmentName") ? `: ${str(formData, "treatmentName")}` : ""}.`,
    feeding: `${session.displayName} recorded feeding for ${label}.`,
    wellness: `${session.displayName} recorded a wellness check for ${label}.`,
    birth: `${session.displayName} recorded a birth for ${label}.`,
    note: `${session.displayName} added a note for ${label}.`,
  };
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: `activity_${type ?? "note"}`,
    description:
      (descriptions[type ?? "note"] ?? `${session.displayName} recorded activity for ${label}.`) +
      (overrodeDuplicate ? " Saved anyway after a duplicate-entry warning." : ""),
  });

  revalidatePath(`/livestock/animals/${livestockId}`);
  revalidatePath("/dashboard");
  redirect(redirectTo);
}

// --- Layer Chicken harvest (dashboard "Log Today's Harvest") -----------

/** Chicken batches eligible for the harvest-logging batch picker. */
export async function getLayerBatches() {
  return db
    .select()
    .from(schema.livestock)
    .where(and(eq(schema.livestock.animalType, "Chicken"), eq(schema.livestock.status, "active")))
    .orderBy(desc(schema.livestock.numberInSet));
}

/** The livestockId used on the most recent harvest entry, to auto-select
 * "last used batch" on the harvest form. */
export async function getLastHarvestBatchId(): Promise<string | null> {
  const [last] = await db
    .select({ livestockId: schema.livestockActivity.livestockId })
    .from(schema.livestockActivity)
    .where(eq(schema.livestockActivity.type, "harvest"))
    .orderBy(desc(schema.livestockActivity.createdAt))
    .limit(1);
  return last?.livestockId ?? null;
}

/**
 * Dedicated "Log Today's Harvest" action for layer chickens: batch picked
 * from a dropdown (no free-text livestockId), egg counts only — no milk,
 * meat, or other activity types. Delegates to recordActivity so the egg
 * inventory credit and audit log stay in one place.
 */
export async function logLayerHarvest(_prev: DuplicateState, formData: FormData): Promise<DuplicateState> {
  const livestockId = str(formData, "livestockId");
  if (!livestockId) redirect("/livestock/harvest");

  const activityForm = new FormData();
  activityForm.set("type", "harvest");
  activityForm.set("date", str(formData, "date") ?? new Date().toISOString().slice(0, 10));
  activityForm.set("regularEggs", num(formData, "regularEggs") ?? "0");
  activityForm.set("oversizedEggs", num(formData, "oversizedEggs") ?? "0");
  activityForm.set("brokenEggs", num(formData, "brokenEggs") ?? "0");
  if (str(formData, "notes")) activityForm.set("notes", str(formData, "notes")!);
  if (isConfirmed(formData)) activityForm.set("confirmDuplicate", "1");

  return recordActivityCore(livestockId, activityForm, "/dashboard");
}

/**
 * Dedicated "Log Milk" action for one specific dairy cow (dashboard quick
 * action, see getDairyCows): yield amount/unit only, no type picker, no egg
 * fields — the animal is fixed by id, never picked or typed. Delegates to
 * recordActivityCore so logging works exactly the same as any other harvest
 * entry (and recordActivityCore's own isChickenAnimal check already keeps
 * egg fields from ever applying to a cow, independent of this form).
 */
export async function logMilk(
  livestockId: string,
  _prev: DuplicateState,
  formData: FormData,
): Promise<DuplicateState> {
  const activityForm = new FormData();
  activityForm.set("type", "harvest");
  activityForm.set("date", str(formData, "date") ?? new Date().toISOString().slice(0, 10));
  if (str(formData, "yieldAmount")) activityForm.set("yieldAmount", str(formData, "yieldAmount")!);
  activityForm.set("yieldUnit", str(formData, "yieldUnit") || "liters");
  if (str(formData, "notes")) activityForm.set("notes", str(formData, "notes")!);
  if (isConfirmed(formData)) activityForm.set("confirmDuplicate", "1");

  return recordActivityCore(livestockId, activityForm, "/dashboard");
}

/**
 * Dedicated "Mortality" action for one specific flock (dashboard quick
 * action): deceased count only, no type picker, no unrelated fields. The
 * rarer "New Set Count (override)" correction stays on the full Record
 * Activity form, not here.
 */
export async function logMortality(livestockId: string, formData: FormData) {
  const activityForm = new FormData();
  activityForm.set("type", "change_count");
  activityForm.set("date", str(formData, "date") ?? new Date().toISOString().slice(0, 10));
  activityForm.set("deceasedCount", num(formData, "deceasedCount") ?? "0");
  if (str(formData, "notes")) activityForm.set("notes", str(formData, "notes")!);

  await recordActivityCore(livestockId, activityForm, "/dashboard");
}

/**
 * Dedicated "Treatment" action for one specific flock (dashboard quick
 * action): treatment name + withdrawal date only, no type picker, no
 * unrelated fields.
 */
export async function logTreatment(livestockId: string, formData: FormData) {
  const activityForm = new FormData();
  activityForm.set("type", "treatment");
  activityForm.set("date", str(formData, "date") ?? new Date().toISOString().slice(0, 10));
  if (str(formData, "treatmentName")) activityForm.set("treatmentName", str(formData, "treatmentName")!);
  if (str(formData, "withdrawalUntil")) activityForm.set("withdrawalUntil", str(formData, "withdrawalUntil")!);
  if (str(formData, "notes")) activityForm.set("notes", str(formData, "notes")!);

  await recordActivityCore(livestockId, activityForm, "/dashboard");
}

/**
 * Dedicated "Weigh & Feed" action for one specific flock (dashboard quick
 * action): weight and feed amount together in one save, no type picker, no
 * unrelated fields. Both are optional — recordActivityCore stores whatever
 * is present regardless of the activity `type`, so one entry can carry
 * both without needing two separate saves.
 */
export async function logWeightAndFeed(livestockId: string, formData: FormData) {
  const activityForm = new FormData();
  activityForm.set("type", "weight");
  activityForm.set("date", str(formData, "date") ?? new Date().toISOString().slice(0, 10));
  if (str(formData, "weight")) activityForm.set("weight", str(formData, "weight")!);
  if (str(formData, "feedAmount")) activityForm.set("feedAmount", str(formData, "feedAmount")!);
  activityForm.set("feedUnit", str(formData, "feedUnit") || "kg");
  if (str(formData, "notes")) activityForm.set("notes", str(formData, "notes")!);

  await recordActivityCore(livestockId, activityForm, "/dashboard");
}

// --- Livestock groups -------------------------------------------------

export async function createLivestockGroup(formData: FormData) {
  const session = await requireUser();
  const name = str(formData, "name") ?? "Unnamed Group";
  const [row] = await db
    .insert(schema.livestockGroups)
    .values({
      name,
      type: (str(formData, "type") as "set" | "smart") ?? "set",
    })
    .returning();
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "livestock_group_created",
    description: `${session.displayName} created livestock group: ${name}.`,
  });
  revalidatePath("/livestock/groups");
  redirect(`/livestock/groups/${row.id}`);
}

/** Admin-only: hides a livestock group (and its member list) from everyone
 * except admins, without deleting anything — the `archived` column already
 * existed on this table but wasn't wired to any visibility filtering. */
export async function hideLivestockGroup(id: string) {
  const session = await requireAdmin();
  const [row] = await db.select().from(schema.livestockGroups).where(eq(schema.livestockGroups.id, id)).limit(1);
  if (!row) redirect("/livestock/groups");

  await db.update(schema.livestockGroups).set({ archived: true }).where(eq(schema.livestockGroups.id, id));
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "livestock_group_hidden",
    description: `${session.displayName} hid the group ${row.name} from non-admin users (all data preserved).`,
  });
  revalidatePath("/livestock/groups");
  revalidatePath(`/livestock/groups/${id}`);
  redirect("/livestock/groups");
}

/** Admin-only: reverses hideLivestockGroup. */
export async function unhideLivestockGroup(id: string) {
  const session = await requireAdmin();
  const [row] = await db.select().from(schema.livestockGroups).where(eq(schema.livestockGroups.id, id)).limit(1);
  if (!row) redirect("/livestock/groups");

  await db.update(schema.livestockGroups).set({ archived: false }).where(eq(schema.livestockGroups.id, id));
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "livestock_group_unhidden",
    description: `${session.displayName} unhid the group ${row.name} — visible to everyone again.`,
  });
  revalidatePath("/livestock/groups");
  revalidatePath(`/livestock/groups/${id}`);
  redirect(`/livestock/groups/${id}`);
}

export async function addLivestockToGroup(groupId: string, formData: FormData) {
  const session = await requireUser();
  const livestockId = str(formData, "livestockId");
  if (livestockId) {
    await db.insert(schema.livestockGroupMembers).values({ groupId, livestockId });
    const [[group], [animal]] = await Promise.all([
      db.select().from(schema.livestockGroups).where(eq(schema.livestockGroups.id, groupId)).limit(1),
      db.select().from(schema.livestock).where(eq(schema.livestock.id, livestockId)).limit(1),
    ]);
    await logActivity({
      userId: session.userId,
      userName: session.displayName,
      action: "livestock_group_member_added",
      description: `${session.displayName} added ${animal?.nameOrLabel ?? "an animal"} to group ${group?.name ?? groupId}.`,
    });
  }
  revalidatePath(`/livestock/groups/${groupId}`);
}

export async function removeLivestockFromGroup(groupId: string, memberId: string) {
  const session = await requireUser();
  const [member] = await db
    .select({ nameOrLabel: schema.livestock.nameOrLabel })
    .from(schema.livestockGroupMembers)
    .innerJoin(schema.livestock, eq(schema.livestock.id, schema.livestockGroupMembers.livestockId))
    .where(eq(schema.livestockGroupMembers.id, memberId))
    .limit(1);
  const [group] = await db.select().from(schema.livestockGroups).where(eq(schema.livestockGroups.id, groupId)).limit(1);
  await db.delete(schema.livestockGroupMembers).where(eq(schema.livestockGroupMembers.id, memberId));
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "livestock_group_member_removed",
    description: `${session.displayName} removed ${member?.nameOrLabel ?? "an animal"} from group ${group?.name ?? groupId}.`,
  });
  revalidatePath(`/livestock/groups/${groupId}`);
}

// --- Grazing -----------------------------------------------------------

export async function createGrazingRecord(formData: FormData) {
  const session = await requireUser();
  const paddockName = str(formData, "paddockName") ?? "Unnamed Paddock";
  await db.insert(schema.grazingRecords).values({
    paddockName,
    livestockGroupId: str(formData, "livestockGroupId"),
    startDate: str(formData, "startDate") ?? new Date().toISOString().slice(0, 10),
    endDate: str(formData, "endDate"),
    notes: str(formData, "notes"),
  });
  await logActivity({
    userId: session.userId,
    userName: session.displayName,
    action: "grazing_record_created",
    description: `${session.displayName} logged grazing at ${paddockName}.`,
  });
  revalidatePath("/livestock/grazing");
}
