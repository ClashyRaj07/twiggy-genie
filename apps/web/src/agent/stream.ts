import { AIMessage, type MessageContent, ToolMessage } from "@langchain/core/messages";
import {
  cartSchema,
  menuSchema,
  orderListSchema,
  orderPreviewSchema,
  orderSchema,
  searchResultSchema,
} from "@twiggy/shared";
import type { ConfirmRequest } from "./confirmation-gate";
import type { GenieEvent } from "./events";

// Turns the graph's ["messages", ...] and ["updates", ...] stream into Genie events: the model's text as it is
// written, each tool call with its arguments and outcome, the cart and order as they change, and the confirmation
// card when the gate pauses.
export async function* genieEvents(stream: AsyncIterable<unknown>): AsyncGenerator<GenieEvent> {
  for await (const part of stream) {
    if (!Array.isArray(part)) continue;
    const [mode, payload] = part as [string, unknown];
    if (mode === "messages") {
      const [message, metadata] = payload as [unknown, { langgraph_node?: string }];
      if (metadata.langgraph_node === "agent" && AIMessage.isInstance(message)) {
        const delta = textOf(message.content);
        if (delta) yield { type: "text", delta };
      }
    } else if (mode === "updates") {
      yield* fromUpdate(payload as Record<string, unknown>);
    }
  }
}

function* fromUpdate(update: Record<string, unknown>): Generator<GenieEvent> {
  for (const [node, value] of Object.entries(update)) {
    if (node === "__interrupt__") {
      for (const pause of value as { value: ConfirmRequest }[]) yield { type: "confirm", request: pause.value };
      continue;
    }
    for (const message of (value as { messages?: unknown[] } | undefined)?.messages ?? []) {
      if (AIMessage.isInstance(message)) {
        for (const call of message.tool_calls ?? []) {
          yield { type: "tool_call", id: call.id ?? call.name, name: call.name, args: call.args };
        }
      } else if (ToolMessage.isInstance(message)) {
        yield* fromToolResult(message);
      }
    }
  }
}

function* fromToolResult(message: ToolMessage): Generator<GenieEvent> {
  const name = message.name ?? "tool";
  const content = textOf(message.content);
  const ok = message.status !== "error";
  const data = ok ? parseJson(content) : null;
  yield { type: "tool_result", id: message.tool_call_id, name, ok, summary: ok ? summarise(name, data) : content };

  if (!ok) return;
  const cart = cartSchema.safeParse(data);
  if ((name === "add_to_cart" || name === "view_cart") && cart.success) yield { type: "cart", cart: cart.data };
  const order = orderSchema.safeParse(data);
  if ((name === "place_order" || name === "cancel_order") && order.success) yield { type: "order", order: order.data };
}

// A one-line outcome for the tool-call trace.
function summarise(name: string, data: unknown): string {
  switch (name) {
    case "search_restaurants": {
      const result = searchResultSchema.safeParse(data);
      return result.success ? `${count(result.data.restaurants.length, "restaurant")} found` : "Searched";
    }
    case "get_menu": {
      const menu = menuSchema.safeParse(data);
      if (!menu.success) return "Menu loaded";
      const allowed = menu.data.dishes.filter((dish) => dish.allowed).length;
      return `${menu.data.restaurant.name}: ${allowed} of ${count(menu.data.dishes.length, "dish")} suit you`;
    }
    case "add_to_cart":
    case "view_cart": {
      const cart = cartSchema.safeParse(data);
      if (!cart.success) return "Cart updated";
      const items = cart.data.items.reduce((sum, item) => sum + item.quantity, 0);
      return items === 0 ? "Cart is empty" : `${count(items, "item")} in the cart, ₹${cart.data.total}`;
    }
    case "preview_order": {
      const preview = orderPreviewSchema.safeParse(data);
      return preview.success ? `Preview: ₹${preview.data.total}, about ${preview.data.eta_minutes} min` : "Previewed";
    }
    case "place_order":
    case "cancel_order": {
      const order = orderSchema.safeParse(data);
      return order.success ? `Order ${order.data.status.toLowerCase()}` : "Done";
    }
    case "track_order": {
      const list = orderListSchema.safeParse(data);
      const [latest] = list.success ? list.data.orders : [];
      return latest ? `Latest order: ${latest.status.toLowerCase().replaceAll("_", " ")}` : "No orders yet";
    }
    default:
      return "Done";
  }
}

function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : noun.endsWith("sh") ? "es" : "s"}`;
}

function textOf(content: MessageContent): string {
  if (typeof content === "string") return content;
  return content.map((block) => (block.type === "text" && "text" in block ? String(block.text) : "")).join("");
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
