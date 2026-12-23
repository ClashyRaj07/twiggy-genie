import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/neon-serverless/migrator";
import { z } from "zod";
import { createDatabase } from "../src/db/client.js";

// Migrations use Neon's direct connection: the pooled one runs in transaction mode and cannot hold the session that
// schema changes and the migration lock need.
const { DATABASE_URL_UNPOOLED } = z.object({ DATABASE_URL_UNPOOLED: z.url() }).parse(process.env);

const db = createDatabase(DATABASE_URL_UNPOOLED);
try {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../src/db/migrations", import.meta.url)) });
  console.log("Migrations applied.");
} finally {
  await db.$client.end();
}
