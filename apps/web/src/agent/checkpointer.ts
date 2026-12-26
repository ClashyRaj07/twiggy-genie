import { type BaseCheckpointSaver, MemorySaver } from "@langchain/langgraph";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { agentEnv } from "@/config/env";

let saver: BaseCheckpointSaver | undefined;

// Conversations are checkpointed in Postgres, in Genie's own schema, so a multi-turn edit works even when each turn
// is served by a different serverless instance. One pool per warm instance. Local development without a database
// keeps them in memory, which lasts as long as the dev server.
export function checkpointer(): BaseCheckpointSaver {
  if (saver) return saver;
  const { GENIE_DATABASE_URL } = agentEnv();
  if (GENIE_DATABASE_URL) {
    saver = PostgresSaver.fromConnString(GENIE_DATABASE_URL, { schema: "genie" });
  } else {
    console.warn("GENIE_DATABASE_URL is not set: conversations are kept in memory for this dev server only.");
    saver = new MemorySaver();
  }
  return saver;
}
