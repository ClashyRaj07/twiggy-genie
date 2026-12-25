import type { EvalTokenRequest, LoginRequest, SignupRequest } from "@twiggy/shared";
import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { type User, users } from "../../db/schema.js";
import { AppError } from "../../errors.js";
import { cityCentre } from "../restaurants/restaurants.service.js";

const BCRYPT_COST = 12;
// Compared against when the email is unknown, so a failed login takes as long whether or not the account exists.
const UNKNOWN_ACCOUNT_HASH = "$2b$12$g.FyS0FgMRkcmfFRJs89G./6r5Dc5nigNXs53arYNladJtNJcw2mC";

export async function signup(db: Database, input: SignupRequest): Promise<User> {
  const [passwordHash, centre] = await Promise.all([
    bcrypt.hash(input.password, BCRYPT_COST),
    cityCentre(db, input.city),
  ]);
  const [user] = await db
    .insert(users)
    .values({
      email: input.email,
      passwordHash,
      diet: input.diet,
      allergens: input.allergens,
      budgetRupees: input.budget ?? null,
      city: input.city,
      addressLine: input.address_line,
      ...centre,
    })
    .onConflictDoNothing({ target: users.email })
    .returning();
  if (!user) throw new AppError(409, "email_taken", "An account with this email already exists.");
  return user;
}

export async function login(db: Database, input: LoginRequest): Promise<User> {
  const [user] = await db.select().from(users).where(eq(users.email, input.email));
  const passwordMatches = await bcrypt.compare(input.password, user?.passwordHash ?? UNKNOWN_ACCOUNT_HASH);
  if (!user || !passwordMatches) throw new AppError(401, "invalid_credentials", "Email or password is incorrect.");
  return user;
}

// A fresh token-only user for automated tests: no email or password, placed at the centre of the requested city.
export async function createEvalUser(db: Database, input: EvalTokenRequest): Promise<User> {
  const centre = await cityCentre(db, input.city);
  const [user] = await db
    .insert(users)
    .values({
      isEval: true,
      diet: input.diet,
      allergens: input.allergens,
      budgetRupees: input.budget ?? null,
      city: input.city,
      addressLine: `${input.city} city centre`,
      ...centre,
    })
    .returning();
  if (!user) throw new Error("Inserting the eval user returned no row");
  return user;
}

export async function revokeTokens(db: Database, userId: string): Promise<void> {
  await db
    .update(users)
    .set({ tokenVersion: sql`${users.tokenVersion} + 1` })
    .where(eq(users.id, userId));
}
