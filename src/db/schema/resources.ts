import {
  pgTable,
  uuid,
  text,
  timestamp,
  numeric,
  date,
  pgEnum,
  boolean,
} from "drizzle-orm/pg-core";

// --- Equipment -------------------------------------------------------

export const equipmentStatusEnum = pgEnum("equipment_status", [
  "operational",
  "needs_service",
  "out_of_service",
  "sold",
]);

export const equipment = pgTable("equipment", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  type: text("type"),
  make: text("make"),
  model: text("model"),
  purchaseDate: date("purchase_date"),
  purchasePrice: numeric("purchase_price", { precision: 14, scale: 2 }),
  status: equipmentStatusEnum("status").notNull().default("operational"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const equipmentMaintenance = pgTable("equipment_maintenance", {
  id: uuid("id").primaryKey().defaultRandom(),
  equipmentId: uuid("equipment_id")
    .notNull()
    .references(() => equipment.id, { onDelete: "cascade" }),
  date: date("date").notNull(),
  description: text("description").notNull(),
  cost: numeric("cost", { precision: 14, scale: 2 }),
  performedBy: text("performed_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// --- Warehouses & Inventory -------------------------------------------

export const warehouses = pgTable("warehouses", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  location: text("location"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const inventoryItems = pgTable("inventory_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  variety: text("variety"),
  category: text("category"),
  unit: text("unit").notNull().default("kilograms"),
  quantityAvailable: numeric("quantity_available", { precision: 14, scale: 2 })
    .notNull()
    .default("0"),
  estValuePerUnit: numeric("est_value_per_unit", { precision: 14, scale: 2 }),
  reorderThreshold: numeric("reorder_threshold", { precision: 14, scale: 2 }),
  avgDailyUsage: numeric("avg_daily_usage", { precision: 14, scale: 2 }),
  // Weighted-average price paid per unit, recalculated on every stock
  // receipt (unaffected by consumption/removal) — see resources-actions.ts.
  // Feeds the recipe cost-per-quintal calculator on the Recipes page.
  avgUnitCost: numeric("avg_unit_cost", { precision: 14, scale: 4 }),
  warehouseId: uuid("warehouse_id").references(() => warehouses.id, {
    onDelete: "set null",
  }),
  archived: text("archived").default("false"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const inventoryTransactionTypeEnum = pgEnum("inventory_transaction_type", [
  "add",
  "remove",
  "adjust",
  "recipe_consume",
  "recipe_produce",
  "feeding_consume",
  "sold",
]);

export const inventoryTransactions = pgTable("inventory_transactions", {
  id: uuid("id").primaryKey().defaultRandom(),
  itemId: uuid("item_id")
    .notNull()
    .references(() => inventoryItems.id, { onDelete: "cascade" }),
  date: timestamp("date", { withTimezone: true }).notNull().defaultNow(),
  type: inventoryTransactionTypeEnum("type").notNull(),
  amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
  resultingQuantity: numeric("resulting_quantity", { precision: 14, scale: 2 }),
  // Price paid per unit for this specific receipt — prices fluctuate, so
  // this is asked for on every "add" and rolled into the item's avgUnitCost.
  unitCost: numeric("unit_cost", { precision: 14, scale: 4 }),
  // Total unloading/offloading cost for this specific receipt (ETB, not
  // per-unit) — e.g. paying porters/a truck to unload a delivery. Spread
  // across `amount` and folded into the weighted-average cost alongside
  // unitCost (see weightedAverageCost/recomputeAvgUnitCost in
  // resources-actions.ts) so recipes price against the item's true landed
  // cost, not just what was paid to the supplier. Also raised as its own
  // Petty Cash expense in the same submission — see recordUnloadingCostExpense
  // in petty-cash.ts.
  unloadingCost: numeric("unloading_cost", { precision: 14, scale: 2 }),
  notes: text("notes"),
  createdByUserId: uuid("created_by_user_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  // Which recipe/formula caused this transaction — only ever set on
  // recipe_consume/recipe_produce rows (see makeRecipe). A real foreign key
  // rather than matching on the `notes` text above, so "how many batches
  // were made with this exact formula" stays accurate even if a recipe is
  // renamed. ON DELETE SET NULL: deleting (archiving, really — recipes are
  // never hard-deleted) a recipe never deletes the production history it
  // caused, only the id-link to it; the notes text still says which recipe
  // it was.
  recipeId: uuid("recipe_id").references(() => inventoryRecipes.id, { onDelete: "set null" }),
});

// --- Recipes (feed mixing etc.) ----------------------------------------

export const inventoryRecipes = pgTable("inventory_recipes", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  producesItemId: uuid("produces_item_id")
    .notNull()
    .references(() => inventoryItems.id, { onDelete: "cascade" }),
  recipeMakesAmount: numeric("recipe_makes_amount", { precision: 14, scale: 2 })
    .notNull()
    .default("1"),
  recipeMakesUnit: text("recipe_makes_unit").notNull().default("kilograms"),
  instructions: text("instructions"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  // A retired formula — hidden from the normal Recipes list and can't be
  // made any more, but never actually deleted: its past batches (and their
  // recipe_id-linked transaction history above) have to stay queryable
  // forever, which a hard delete would break. Admins can still see and
  // restore (unarchive) an archived recipe; everyone else never sees it.
  archived: boolean("archived").notNull().default(false),
});

export const inventoryRecipeIngredients = pgTable("inventory_recipe_ingredients", {
  id: uuid("id").primaryKey().defaultRandom(),
  recipeId: uuid("recipe_id")
    .notNull()
    .references(() => inventoryRecipes.id, { onDelete: "cascade" }),
  ingredientItemId: uuid("ingredient_item_id")
    .notNull()
    .references(() => inventoryItems.id, { onDelete: "restrict" }),
  amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
  unit: text("unit").notNull().default("kilograms"),
});

export type Equipment = typeof equipment.$inferSelect;
export type Warehouse = typeof warehouses.$inferSelect;
export type InventoryItem = typeof inventoryItems.$inferSelect;
export type InventoryTransaction = typeof inventoryTransactions.$inferSelect;
export type InventoryRecipe = typeof inventoryRecipes.$inferSelect;
export type InventoryRecipeIngredient = typeof inventoryRecipeIngredients.$inferSelect;
