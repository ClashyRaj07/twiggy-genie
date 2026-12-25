import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.url(),
  // Signs every session and bearer token; at least 32 characters so it cannot be guessed.
  JWT_SECRET: z.string().min(32),
});

export const env = envSchema.parse(process.env);
