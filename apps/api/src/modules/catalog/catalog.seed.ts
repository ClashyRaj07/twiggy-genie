import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ALLERGENS, CITIES, VEG_TYPES } from "@twiggy/shared";
import { getTableColumns, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { z } from "zod";
import type { Database } from "../../db/client.js";
import { dishes, restaurants } from "../../db/schema.js";
import { stripInstructions } from "../../guardrails/prompt-injection.js";

// The dataset's own field names and ranges; a record that does not match stops the seed before anything is written.
const restaurantRecord = z.object({
  id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  city: z.enum(CITIES),
  cuisine: z.string().min(1),
  description: z.string(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  rating: z.number().min(0).max(5),
  open_hours: z.string().regex(/^\d{2}:\d{2}-\d{2}:\d{2}$/),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});

const dishRecord = z.object({
  id: z.string().regex(/^D\d{4}$/),
  restaurant_id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  veg_type: z.enum(VEG_TYPES),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.enum(ALLERGENS)),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
});

const catalogSchema = z.object({ restaurants: z.array(restaurantRecord), dishes: z.array(dishRecord) });

export async function readCatalogFiles(datasetDir: string): Promise<unknown> {
  const read = async (file: string) => JSON.parse(await readFile(join(datasetDir, file), "utf8"));
  return { restaurants: await read("restaurants.json"), dishes: await read("dishes.json") };
}

// Inserts the catalogue, or brings existing rows up to date, so the seed can run more than once.
export async function seedCatalog(db: Database, input: unknown) {
  const catalog = catalogSchema.parse(input);
  const flagged: string[] = [];

  const restaurantRows = catalog.restaurants.map((record) => {
    const description = stripInstructions(record.description);
    if (description.flagged) flagged.push(record.id);
    return {
      id: record.id,
      name: record.name,
      city: record.city,
      cuisine: record.cuisine,
      description: description.text,
      descriptionFlagged: description.flagged,
      lat: record.lat,
      lng: record.lng,
      rating: record.rating,
      openHours: record.open_hours,
      isOpen: record.is_open,
      priceBand: record.price_band,
    };
  });

  const dishRows = catalog.dishes.map((record) => ({
    id: record.id,
    restaurantId: record.restaurant_id,
    name: record.name,
    vegType: record.veg_type,
    jainFriendly: record.jain_friendly,
    spiceLevel: record.spice_level,
    allergens: record.allergens,
    priceRupees: record.price,
    prepMinutes: record.prep_minutes,
    rating: record.rating,
  }));

  await db.transaction(async (tx) => {
    await tx
      .insert(restaurants)
      .values(restaurantRows)
      .onConflictDoUpdate({ target: restaurants.id, set: updateFromExcluded(restaurants) });
    await tx
      .insert(dishes)
      .values(dishRows)
      .onConflictDoUpdate({ target: dishes.id, set: updateFromExcluded(dishes) });
  });

  return { restaurants: restaurantRows.length, dishes: dishRows.length, flagged };
}

// On conflict, take every column except the primary key from the incoming row (Postgres calls it `excluded`).
function updateFromExcluded(table: PgTable) {
  return Object.fromEntries(
    Object.entries(getTableColumns(table))
      .filter(([, column]) => !column.primary)
      .map(([key, column]) => [key, sql.raw(`excluded."${column.name}"`)]),
  );
}
