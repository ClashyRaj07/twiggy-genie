import type { Profile, ProfileUpdate } from "@twiggy/shared";
import { eq } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { type User, users } from "../../db/schema.js";
import { cityCentre } from "../restaurants/restaurants.service.js";

export function toProfile(user: User): Profile {
  return {
    id: user.id,
    email: user.email,
    diet: user.diet,
    allergens: user.allergens,
    budget: user.budgetRupees,
    city: user.city,
    address_line: user.addressLine,
  };
}

export async function updateProfile(db: Database, user: User, update: ProfileUpdate): Promise<User> {
  const changes: Partial<typeof users.$inferInsert> = {};
  if (update.diet) changes.diet = update.diet;
  if (update.allergens) changes.allergens = update.allergens;
  if (update.address_line) changes.addressLine = update.address_line;
  if (update.budget !== undefined) changes.budgetRupees = update.budget;
  if (update.city) Object.assign(changes, { city: update.city }, await cityCentre(db, update.city));

  const [updated] = await db.update(users).set(changes).where(eq(users.id, user.id)).returning();
  if (!updated) throw new Error("Updating the profile returned no row");
  return updated;
}
