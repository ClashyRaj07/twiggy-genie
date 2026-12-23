import { defineConfig } from "drizzle-kit";

// Only generates SQL from the schema; scripts/migrate.ts applies it.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./src/db/migrations",
});
