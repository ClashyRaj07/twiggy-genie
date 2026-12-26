import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { z } from "zod";

// Creates the checkpoint tables in the genie schema. Run once per database, after the schema and role exist.
const { GENIE_DATABASE_URL } = z.object({ GENIE_DATABASE_URL: z.url() }).parse(process.env);

const saver = PostgresSaver.fromConnString(GENIE_DATABASE_URL, { schema: "genie" });
try {
  await saver.setup();
  console.log("Checkpoint tables are ready in the genie schema.");
} finally {
  await saver.end();
}
