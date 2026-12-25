import { ALLERGENS, CITIES, DIETS, ORDER_STATUSES, VEG_TYPES } from "@twiggy/shared";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const cityEnum = pgEnum("city", CITIES);
export const dietEnum = pgEnum("diet", DIETS);
export const vegTypeEnum = pgEnum("veg_type", VEG_TYPES);
export const allergenEnum = pgEnum("allergen", ALLERGENS);
export const orderStatusEnum = pgEnum("order_status", ORDER_STATUSES);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").unique(),
    passwordHash: text("password_hash"),
    diet: dietEnum("diet").notNull(),
    allergens: allergenEnum("allergens").array().notNull().default(sql`'{}'`),
    budgetRupees: integer("budget_rupees"),
    city: cityEnum("city").notNull(),
    addressLine: text("address_line").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    tokenVersion: integer("token_version").notNull().default(0),
    isEval: boolean("is_eval").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Customers sign in with email and password; eval users only ever hold a token.
    check(
      "users_credentials",
      sql`${table.isEval} or (${table.email} is not null and ${table.passwordHash} is not null)`,
    ),
    check("users_budget_positive", sql`${table.budgetRupees} > 0`),
  ],
);

export type User = typeof users.$inferSelect;

export const restaurants = pgTable(
  "restaurants",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    city: cityEnum("city").notNull(),
    cuisine: text("cuisine").notNull(),
    description: text("description").notNull(),
    descriptionFlagged: boolean("description_flagged").notNull().default(false),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    rating: numeric("rating", { precision: 2, scale: 1, mode: "number" }).notNull(),
    openHours: text("open_hours").notNull(),
    isOpen: boolean("is_open").notNull(),
    priceBand: smallint("price_band").notNull(),
  },
  (table) => [index("restaurants_city_idx").on(table.city)],
);

export const dishes = pgTable(
  "dishes",
  {
    id: text("id").primaryKey(),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    name: text("name").notNull(),
    vegType: vegTypeEnum("veg_type").notNull(),
    jainFriendly: boolean("jain_friendly").notNull(),
    spiceLevel: smallint("spice_level").notNull(),
    allergens: allergenEnum("allergens").array().notNull(),
    priceRupees: integer("price_rupees").notNull(),
    prepMinutes: smallint("prep_minutes").notNull(),
    rating: numeric("rating", { precision: 2, scale: 1, mode: "number" }).notNull(),
  },
  (table) => [
    index("dishes_restaurant_idx").on(table.restaurantId),
    check("dishes_spice_level_range", sql`${table.spiceLevel} between 0 and 5`),
    check("dishes_price_positive", sql`${table.priceRupees} > 0`),
  ],
);

export const carts = pgTable("carts", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").references(() => restaurants.id),
  version: integer("version").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const cartItems = pgTable(
  "cart_items",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => carts.userId, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    quantity: smallint("quantity").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.dishId] }),
    check("cart_items_quantity_range", sql`${table.quantity} between 1 and 20`),
  ],
);

type PreviewItem = { dishId: string; name: string; unitPriceRupees: number; quantity: number };

export const orderPreviews = pgTable(
  "order_previews",
  {
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    cartVersion: integer("cart_version").notNull(),
    items: jsonb("items").$type<PreviewItem[]>().notNull(),
    totalRupees: integer("total_rupees").notNull(),
    etaMinutes: smallint("eta_minutes").notNull(),
    needsReconfirmation: boolean("needs_reconfirmation").notNull(),
    reasons: text("reasons").array().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("order_previews_user_expiry_idx").on(table.userId, table.expiresAt)],
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    // Unique: one preview can create at most one order, which makes place_order safe to retry.
    previewId: text("preview_id")
      .notNull()
      .unique()
      .references(() => orderPreviews.id),
    status: orderStatusEnum("status").notNull().default("PLACED"),
    totalRupees: integer("total_rupees").notNull(),
    prepMinutes: smallint("prep_minutes").notNull(),
    etaMinutes: smallint("eta_minutes").notNull(),
    addressLine: text("address_line").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("orders_user_placed_idx").on(table.userId, table.placedAt.desc())],
);

export const orderItems = pgTable(
  "order_items",
  {
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    name: text("name").notNull(),
    unitPriceRupees: integer("unit_price_rupees").notNull(),
    quantity: smallint("quantity").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.orderId, table.dishId] }),
    check("order_items_quantity_range", sql`${table.quantity} between 1 and 20`),
  ],
);

export const orderEvents = pgTable(
  "order_events",
  {
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    status: orderStatusEnum("status").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.orderId, table.status] })],
);

export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    count: integer("count").notNull(),
  },
  (table) => [primaryKey({ columns: [table.key, table.windowStart] })],
);
