import { AIMessage, type BaseMessage, SystemMessage } from "@langchain/core/messages";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { type BaseCheckpointSaver, END, MessagesAnnotation, START, StateGraph } from "@langchain/langgraph";
import { confirmationGate, previewAwaitingConfirmation } from "./confirmation-gate";
import { modelView } from "./history";
import { lastAiMessage, runTool, toolCallsOf } from "./tool-calls";

// Anything that answers a conversation with one message, which may call tools: the model chain, or a fake in tests.
export type ChatModel = { invoke(messages: BaseMessage[]): Promise<BaseMessage> };

type GenieGraphOptions = {
  model: ChatModel;
  tools: StructuredToolInterface[];
  systemPrompt: string;
  checkpointer: BaseCheckpointSaver;
};

// The Genie agent. The model answers or calls tools; every tool runs through MCP except place_order. Ordering always
// passes through the confirmation gate: as soon as an order is previewed, or when the model calls place_order.
//
//   START -> agent -> tools -> agent ... -> END
//              |        \-> confirm (fresh preview, or place_order called) -> agent, or END on "Not now"
//              \-> confirm (the model stopped on a preview it has not offered yet)
export function createGenieGraph({ model, tools, systemPrompt, checkpointer }: GenieGraphOptions) {
  const toolsByName = new Map(tools.map((tool) => [tool.name, tool]));
  const placeOrder = toolsByName.get("place_order");
  if (!placeOrder) throw new Error("The MCP server did not provide place_order");

  return (
    new StateGraph(MessagesAnnotation)
      .addNode("agent", async (state) => ({
        messages: [await model.invoke([new SystemMessage(systemPrompt), ...modelView(state.messages)])],
      }))
      .addNode("tools", async (state) => {
        const calls = toolCallsOf(lastAiMessage(state.messages)).filter((call) => call.name !== "place_order");
        const results = [];
        for (const call of calls) results.push(await runTool(toolsByName.get(call.name), call));
        return { messages: results };
      })
      .addNode("confirm", confirmationGate(placeOrder))
      .addEdge(START, "agent")
      .addConditionalEdges(
        "agent",
        (state) => {
          if (toolCallsOf(lastAiMessage(state.messages)).length > 0) return "tools";
          return previewAwaitingConfirmation(state.messages) ? "confirm" : END;
        },
        ["tools", "confirm", END],
      )
      .addConditionalEdges(
        "tools",
        // Straight to the card after a preview: the card shows every detail, so no model call is spent describing it.
        (state) =>
          toolCallsOf(lastAiMessage(state.messages), "place_order").length > 0 ||
          previewAwaitingConfirmation(state.messages)
            ? "confirm"
            : "agent",
        ["confirm", "agent"],
      )
      // The gate ends the turn itself after a plain "Not now"; otherwise the model answers what happened.
      .addConditionalEdges("confirm", (state) => (AIMessage.isInstance(state.messages.at(-1)) ? END : "agent"), [
        "agent",
        END,
      ])
      .compile({ checkpointer })
  );
}

export type GenieGraph = ReturnType<typeof createGenieGraph>;
