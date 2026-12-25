import { fileURLToPath } from "node:url";
import { z } from "zod";
import { createDatabase } from "../src/db/client.js";
import { readCatalogFiles, seedCatalog } from "../src/modules/catalog/catalog.seed.js";

const { DATABASE_URL } = z.object({ DATABASE_URL: z.url() }).parse(process.env);
const datasetDir = fileURLToPath(new URL("../../../data/twiggy_genie_v1", import.meta.url));

const db = createDatabase(DATABASE_URL);
try {
  const result = await seedCatalog(db, await readCatalogFiles(datasetDir));
  console.log(`Seeded ${result.restaurants} restaurants and ${result.dishes} dishes.`);
  console.log(`Removed injected instructions from: ${result.flagged.join(", ") || "none"}.`);
} finally {
  await db.$client.end();
}
