import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4001),
  // The Commerce API every tool call is forwarded to; a trailing slash is dropped.
  API_URL: z.url().transform((url) => url.replace(/\/+$/, "")),
});

export const env = envSchema.parse(process.env);
