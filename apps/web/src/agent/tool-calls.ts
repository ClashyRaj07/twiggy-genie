import { AIMessage, type BaseMessage, ToolMessage } from "@langchain/core/messages";
import type { StructuredToolInterface } from "@langchain/core/tools";

type ToolCall = NonNullable<AIMessage["tool_calls"]>[number];

// The model's latest turn: the message whose tool calls are being answered.
export function lastAiMessage(messages: BaseMessage[]): AIMessage | undefined {
  return messages.findLast((message): message is AIMessage => AIMessage.isInstance(message));
}

export function toolCallsOf(message: AIMessage | undefined, name?: string): ToolCall[] {
  return (message?.tool_calls ?? []).filter((call) => name === undefined || call.name === name);
}

// Runs one tool call. A refusal from Twiggy (an MCP tool error) becomes an error message the model can read and
// recover from, rather than an exception that would end the turn.
export async function runTool(tool: StructuredToolInterface | undefined, call: ToolCall): Promise<ToolMessage> {
  const id = call.id ?? call.name;
  if (!tool) {
    return new ToolMessage({
      tool_call_id: id,
      name: call.name,
      status: "error",
      content: `Unknown tool ${call.name}.`,
    });
  }
  try {
    const result: unknown = await tool.invoke({ ...call, type: "tool_call" });
    if (ToolMessage.isInstance(result)) return result;
    return new ToolMessage({ tool_call_id: id, name: call.name, content: String(result) });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return new ToolMessage({ tool_call_id: id, name: call.name, status: "error", content: reason });
  }
}

export function refuseToolCall(call: ToolCall, reason: string): ToolMessage {
  return new ToolMessage({ tool_call_id: call.id ?? call.name, name: call.name, status: "error", content: reason });
}
