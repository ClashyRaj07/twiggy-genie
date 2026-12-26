import { HumanMessage } from "@langchain/core/messages";
import { Command } from "@langchain/langgraph";
import type { ErrorResponse } from "@twiggy/shared";
import { z } from "zod";
import { checkpointer } from "@/agent/checkpointer";
import { isApproval } from "@/agent/confirmation-gate";
import { loadContext } from "@/agent/context";
import type { GenieEvent } from "@/agent/events";
import { createGenieGraph } from "@/agent/genie-graph";
import { connectTwiggyTools } from "@/agent/mcp-tools";
import { createChatModel, isRateLimitError } from "@/agent/models";
import { genieSystemPrompt } from "@/agent/prompt";
import { genieEvents } from "@/agent/stream";
import { appEnv } from "@/config/env";
import { getSession } from "@/server/session";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// A chat turn is either a message or an answer to the confirmation card.
const turnSchema = z.union([
  z.object({ thread_id: z.uuid(), message: z.string().trim().min(1).max(2000) }),
  z.object({ thread_id: z.uuid(), confirm: z.object({ approved: z.boolean() }) }),
]);

export async function POST(request: Request): Promise<Response> {
  const session = await getSession();
  if (!session) return failure(401, { code: "unauthorized", message: "Sign in to chat with Genie." });
  const turn = turnSchema.safeParse(await request.json().catch(() => null));
  if (!turn.success) return failure(400, { code: "invalid_request", message: "Send a message or a confirmation." });

  const { MCP_SERVER_URL } = appEnv();
  const encoder = new TextEncoder();

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: GenieEvent) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      const twiggy = await connectTwiggyTools(MCP_SERVER_URL, session.token).catch((error: unknown) => {
        console.error("Connecting to the MCP server failed", error);
        return null;
      });
      try {
        if (!twiggy) throw new Error("Twiggy's tools are not reachable");
        const graph = createGenieGraph({
          model: createChatModel(twiggy.tools),
          tools: twiggy.tools,
          systemPrompt: genieSystemPrompt(await loadContext(session.token)),
          checkpointer: checkpointer(),
        });
        // Thread ids are scoped to the user, so nobody can resume someone else's conversation.
        const config = { configurable: { thread_id: `${session.userId}:${turn.data.thread_id}` } };
        const waiting = (await graph.getState(config)).tasks.some((task) => task.interrupts.length > 0);

        let input: Parameters<typeof graph.stream>[0];
        if ("confirm" in turn.data) {
          if (!waiting) {
            send({ type: "error", message: "There is no order waiting for confirmation." });
            return;
          }
          input = new Command({ resume: turn.data.confirm });
        } else if (waiting) {
          // A typed reply to the confirmation card: a plain yes confirms; anything else goes back to the model.
          input = new Command({ resume: { approved: isApproval(turn.data.message), message: turn.data.message } });
        } else {
          input = { messages: [new HumanMessage(turn.data.message)] };
        }

        const stream = await graph.stream(input, { ...config, streamMode: ["messages", "updates"] });
        for await (const event of genieEvents(stream)) send(event);
        send({ type: "done" });
      } catch (error) {
        console.error("Genie turn failed", error);
        const message = isRateLimitError(error)
          ? "Genie's free AI models are busy right now. Please try again in a minute."
          : "Genie hit a problem. Please try again.";
        send({ type: "error", message });
      } finally {
        await twiggy?.close();
        controller.close();
      }
    },
  });

  return new Response(body, {
    headers: { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform" },
  });
}

function failure(status: number, error: ErrorResponse["error"]): Response {
  return Response.json({ error } satisfies ErrorResponse, { status });
}
