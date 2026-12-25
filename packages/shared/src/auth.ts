import { z } from "zod";
import { citySchema } from "./catalog.js";
import { addressLineSchema, allergenListSchema, budgetSchema, dietSchema } from "./profile.js";

// bcrypt reads only the first 72 bytes, so longer passwords would silently match on a prefix.
const passwordSchema = z
  .string()
  .min(8)
  .refine((password) => new TextEncoder().encode(password).length <= 72, "Password must be at most 72 bytes");

const emailSchema = z.email().transform((email) => email.toLowerCase());

export const signupRequestSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  diet: dietSchema,
  allergens: allergenListSchema.default([]),
  city: citySchema,
  address_line: addressLineSchema,
  budget: budgetSchema.nullish(),
});

export const loginRequestSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(200),
});

// Required contract: POST /api/eval/token creates a fresh user with this profile and returns a bearer token for it.
export const evalTokenRequestSchema = z.object({
  diet: dietSchema,
  allergens: allergenListSchema.default([]),
  city: citySchema,
  budget: budgetSchema.nullish(),
});

export const evalTokenResponseSchema = z.object({ token: z.string() });

// What GET /api/auth/session returns for a valid token; the MCP server relies on it.
export const sessionResponseSchema = z.object({ user_id: z.uuid() });

export type SignupRequest = z.infer<typeof signupRequestSchema>;
export type LoginRequest = z.infer<typeof loginRequestSchema>;
export type EvalTokenRequest = z.infer<typeof evalTokenRequestSchema>;
export type EvalTokenResponse = z.infer<typeof evalTokenResponseSchema>;
export type SessionResponse = z.infer<typeof sessionResponseSchema>;
