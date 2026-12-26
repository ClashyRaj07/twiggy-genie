import { z } from "zod";
import { createDatabase } from "../src/db/client.js";
import { seedTestUsers } from "../src/modules/auth/test-users.seed.js";

// Creates the README's test logins. Run after the catalogue seed: sign-up places each user at their city's centre.
const { DATABASE_URL } = z.object({ DATABASE_URL: z.url() }).parse(process.env);

const db = createDatabase(DATABASE_URL);
try {
  const { created, existing } = await seedTestUsers(db);
  console.log(`Created: ${created.join(", ") || "none"}.`);
  console.log(`Already there: ${existing.join(", ") || "none"}.`);
} finally {
  await db.$client.end();
}
