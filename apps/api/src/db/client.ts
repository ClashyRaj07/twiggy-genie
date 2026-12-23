import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema.js";

// Production runs on Neon's pooled driver and tests on PGlite. Both satisfy this type, so code accepts either.
export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;

// Neon's WebSocket pool, rather than its HTTP driver, because placing an order needs an interactive transaction.
export function createDatabase(connectionString: string) {
  return drizzle({ client: new Pool({ connectionString }), schema });
}
