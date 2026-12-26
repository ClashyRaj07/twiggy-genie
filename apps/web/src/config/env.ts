import { z } from "zod";

const baseUrl = z.url().transform((url) => url.replace(/\/+$/, ""));
const isProduction = process.env.NODE_ENV === "production";

const appSchema = z.object({ API_URL: baseUrl, MCP_SERVER_URL: baseUrl });

const agentSchema = z.object({
  GROQ_API_KEY: z.string().min(1),
  // Both required in production. In local development they may be left out: the model chain then stops at Groq,
  // and conversations live in the dev server's memory instead of Postgres.
  OPENROUTER_API_KEY: isProduction ? z.string().min(1) : z.string().min(1).optional(),
  // The last-resort model, tried only when both Groq models fail. The free router costs nothing; the final deployment
  // sets openai/gpt-oss-120b, the same model as Groq's primary, so a fallback answers with the same quality.
  OPENROUTER_MODEL: z.string().min(1).default("openrouter/free"),
  // Genie's own Postgres role, limited to the genie schema where conversations are checkpointed.
  GENIE_DATABASE_URL: isProduction ? z.url() : z.url().optional(),
});

let app: z.infer<typeof appSchema> | undefined;
let agent: z.infer<typeof agentSchema> | undefined;

// Where the Commerce API and the MCP server live. Read on first use, so building the app needs no settings.
export function appEnv(): z.infer<typeof appSchema> {
  app ??= appSchema.parse(process.env);
  return app;
}

// What the agent needs on top: model keys and its checkpoint database.
export function agentEnv(): z.infer<typeof agentSchema> {
  agent ??= agentSchema.parse(process.env);
  return agent;
}
