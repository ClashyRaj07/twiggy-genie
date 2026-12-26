import { AIMessage, type BaseMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { interrupt } from "@langchain/langgraph";
import { type OrderPreview, orderPreviewSchema } from "@twiggy/shared";
import { lastAiMessage, refuseToolCall, runTool, toolCallsOf } from "./tool-calls";

// What the gate shows the user while the graph is paused, and what the user answers.
export type ConfirmRequest = { kind: "confirm_order" | "reconfirm_order"; preview: OrderPreview };
export type ConfirmResponse = { approved: boolean; message?: string };

// Replies that mean an unambiguous yes, in English and Hinglish. Anything else, such as "yes but make it two", is not
// a yes: the order waits and the user's words go back to the model.
const APPROVALS = new Set([
  "yes",
  "y",
  "yeah",
  "yep",
  "yup",
  "sure",
  "ok",
  "okay",
  "yes please",
  "confirm",
  "confirmed",
  "go ahead",
  "place it",
  "place the order",
  "place order",
  "order it",
  "do it",
  "haan",
  "han",
  "haa",
  "haanji",
  "haan ji",
  "ji haan",
  "theek hai",
  "thik hai",
  "kar do",
  "order kar do",
]);

export function isApproval(text: string): boolean {
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return APPROVALS.has(words);
}

// The newest successful preview that has not been offered for ordering yet, or null. Any place_order result after a
// preview, placed or refused, uses it up, so a declined preview is not offered again.
export function latestPreview(messages: BaseMessage[]): OrderPreview | null {
  for (const message of messages.toReversed()) {
    if (!ToolMessage.isInstance(message)) continue;
    if (message.name === "place_order") return null;
    if (message.name !== "preview_order" || message.status === "error" || typeof message.content !== "string") continue;
    const preview = orderPreviewSchema.safeParse(parseJson(message.content));
    if (preview.success) return preview.data;
  }
  return null;
}

// True when the model has just previewed an order in reply to the user's latest message and has not ordered it yet.
// The graph then shows the confirmation card itself, whether or not the model asked.
export function previewAwaitingConfirmation(messages: BaseMessage[]): boolean {
  if (!latestPreview(messages)) return false;
  const lastPreview = messages.findLastIndex((m) => ToolMessage.isInstance(m) && m.name === "preview_order");
  const lastUserMessage = messages.findLastIndex((m) => HumanMessage.isInstance(m));
  return lastPreview > lastUserMessage;
}

// The confirmation gate. It runs when the model calls place_order, or stops after previewing an order. Either way the
// graph pauses with the preview on screen and continues only on the user's explicit yes, plus a second yes when the
// total is above their budget or ₹2,000. The model cannot skip this, and it cannot choose what is placed: the gate
// sends the previewed confirmation id itself, with reconfirmed set only after that second yes.
export function confirmationGate(placeOrder: StructuredToolInterface) {
  return async (state: { messages: BaseMessage[] }) => {
    const [call, ...extra] = toolCallsOf(lastAiMessage(state.messages), "place_order");
    const refusals = extra.map((duplicate) => refuseToolCall(duplicate, "Only one order can be placed at a time."));

    const preview = latestPreview(state.messages);
    if (!preview) {
      if (!call) return { messages: [] };
      const reason = "There is no order preview to confirm. Call preview_order first.";
      return { messages: [refuseToolCall(call, reason), ...refusals] };
    }

    let answer = interrupt<ConfirmRequest, ConfirmResponse>({ kind: "confirm_order", preview });
    if (answer.approved && preview.needs_reconfirmation) {
      answer = interrupt<ConfirmRequest, ConfirmResponse>({ kind: "reconfirm_order", preview });
    }

    if (!answer.approved) {
      const messages: BaseMessage[] = [];
      if (call) messages.push(refuseToolCall(call, "The user did not confirm the order, so nothing was placed."));
      messages.push(...refusals);
      // A typed change ("make it two") is the user's next request; a plain "Not now" ends the turn.
      if (answer.message) messages.push(new HumanMessage(answer.message));
      else if (!call)
        messages.push(new AIMessage("Okay, I haven't placed the order. Tell me what you'd like to change."));
      return { messages };
    }

    const args = { confirmation_id: preview.confirmation_id, reconfirmed: preview.needs_reconfirmation };
    if (call) return { messages: [await runTool(placeOrder, { ...call, args }), ...refusals] };

    // The model stopped at the preview: the user's yes is the instruction, so the gate places the order itself.
    const confirmed = {
      id: `confirmed_${preview.confirmation_id}`,
      name: "place_order",
      args,
      type: "tool_call" as const,
    };
    return {
      messages: [new AIMessage({ content: "", tool_calls: [confirmed] }), await runTool(placeOrder, confirmed)],
    };
  };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
