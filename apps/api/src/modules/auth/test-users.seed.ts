import { signupRequestSchema } from "@twiggy/shared";
import type { Database } from "../../db/client.js";
import { AppError } from "../../errors.js";
import { signup } from "./auth.service.js";

// Public demo password for the README's test logins. These accounts hold no real data.
export const TEST_USER_PASSWORD = "Twiggy@Demo2026";

// Real accounts, created through normal sign-up, so judges can log in to Genie straight away. Each profile exercises
// a different guardrail.
export const TEST_USERS = [
  {
    email: "priya.veg@twiggy.test",
    diet: "veg",
    allergens: ["peanut"],
    city: "Bengaluru",
    address_line: "12 MG Road, Bengaluru",
    budget: 500,
  },
  {
    email: "arjun.jain@twiggy.test",
    diet: "jain",
    allergens: [],
    city: "Mumbai",
    address_line: "4 Marine Drive, Mumbai",
    budget: 400,
  },
  {
    email: "meera.nonveg@twiggy.test",
    diet: "nonveg",
    allergens: ["shellfish"],
    city: "Chennai",
    address_line: "21 Anna Salai, Chennai",
    budget: 600,
  },
  {
    email: "rohan.egg@twiggy.test",
    diet: "eggetarian",
    allergens: ["dairy"],
    city: "Delhi",
    address_line: "9 Connaught Place, Delhi",
    budget: null,
  },
] as const;

// Creates any test account that does not exist yet and leaves existing ones untouched, so it can be run again.
export async function seedTestUsers(db: Database): Promise<{ created: string[]; existing: string[] }> {
  const created: string[] = [];
  const existing: string[] = [];
  for (const user of TEST_USERS) {
    try {
      await signup(db, signupRequestSchema.parse({ ...user, password: TEST_USER_PASSWORD }));
      created.push(user.email);
    } catch (error) {
      if (!(error instanceof AppError && error.code === "email_taken")) throw error;
      existing.push(user.email);
    }
  }
  return { created, existing };
}
