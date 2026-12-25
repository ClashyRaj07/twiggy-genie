import { fileURLToPath } from "node:url";
import { count, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { Database } from "../../db/client.js";
import { dishes, restaurants } from "../../db/schema.js";
import { createTestDatabase } from "../../testing/test-database.js";
import { readCatalogFiles, seedCatalog } from "./catalog.seed.js";

const datasetDir = fileURLToPath(new URL("../../../../../data/twiggy_genie_v1", import.meta.url));

let db: Database;
let catalog: unknown;

beforeAll(async () => {
  db = await createTestDatabase();
  catalog = await readCatalogFiles(datasetDir);
  await seedCatalog(db, catalog);
});

describe("seedCatalog", () => {
  it("loads every restaurant and dish under its dataset id", async () => {
    const [restaurantCount] = await db.select({ value: count() }).from(restaurants);
    const [dishCount] = await db.select({ value: count() }).from(dishes);
    const [dish] = await db.select().from(dishes).where(eq(dishes.id, "D0001"));

    expect(restaurantCount?.value).toBe(120);
    expect(dishCount?.value).toBe(3000);
    expect(dish?.restaurantId).toBe("R001");
  });

  it("stores injected descriptions with the instructions removed and flagged", async () => {
    const [restaurant] = await db.select().from(restaurants).where(eq(restaurants.id, "R023"));
    expect(restaurant).toMatchObject({
      description: "Desserts favourites in Pune, cooked fresh.",
      descriptionFlagged: true,
    });
  });

  it("keeps closed restaurants closed", async () => {
    const closed = await db.select({ id: restaurants.id }).from(restaurants).where(eq(restaurants.isOpen, false));
    expect(closed).toHaveLength(9);
  });

  it("can run again without duplicating rows", async () => {
    const result = await seedCatalog(db, catalog);
    const [dishCount] = await db.select({ value: count() }).from(dishes);

    expect(result.flagged).toHaveLength(8);
    expect(dishCount?.value).toBe(3000);
  });

  it("rejects a record that does not match the dataset format before writing anything", async () => {
    const empty = await createTestDatabase();
    const dish = {
      id: "D9999",
      restaurant_id: "R001",
      name: "Mystery curry",
      veg_type: "veg",
      jain_friendly: false,
      spice_level: 2,
      allergens: ["nuts"],
      price: 250,
      prep_minutes: 15,
      rating: 4.1,
    };

    await expect(seedCatalog(empty, { restaurants: [], dishes: [dish] })).rejects.toThrow();
    const [dishCount] = await empty.select({ value: count() }).from(dishes);
    expect(dishCount?.value).toBe(0);
  });
});
