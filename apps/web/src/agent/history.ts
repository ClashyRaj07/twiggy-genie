import { type BaseMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { cartSchema, menuSchema, searchResultSchema } from "@twiggy/shared";

// What the model sees of the conversation. Successful tool results from earlier turns are shortened to the facts a
// follow-up needs (restaurant and dish ids, names and prices), because full results are the bulk of every request and
// free tiers limit tokens per minute. Nothing is hidden outright: a model that cannot see earlier options invents an
// answer instead of searching again. Refusals and the current turn's results stay whole, and the stored conversation,
// which the confirmation gate reads, never changes.
export function modelView(messages: BaseMessage[]): BaseMessage[] {
  const currentTurn = messages.findLastIndex((message) => HumanMessage.isInstance(message));
  return messages.map((message, index) => {
    if (index > currentTurn || !ToolMessage.isInstance(message) || message.status === "error") return message;
    if (typeof message.content !== "string") return message;
    return new ToolMessage({
      tool_call_id: message.tool_call_id,
      name: message.name,
      status: message.status,
      content: shorten(message.name, message.content),
    });
  });
}

function shorten(name: string | undefined, content: string): string {
  const data = parseJson(content);
  const search = searchResultSchema.safeParse(data);
  if (name === "search_restaurants" && search.success) {
    const lines = search.data.restaurants.map(
      (r) =>
        `${r.id} ${r.name} (${r.cuisine}, ${r.eta_minutes} min): ${r.dishes.map((d) => `${d.id} ${d.name} ₹${d.price}`).join(", ")}`,
    );
    return `Earlier search, shortened. ${lines.length} restaurants:\n${lines.join("\n")}`;
  }
  const menu = menuSchema.safeParse(data);
  if (name === "get_menu" && menu.success) {
    const allowed = menu.data.dishes.filter((dish) => dish.allowed);
    const dishes = allowed.map((d) => `${d.id} ${d.name} ₹${d.price}`).join(", ");
    return `Earlier menu, shortened. ${menu.data.restaurant.id} ${menu.data.restaurant.name}, dishes the user can eat: ${dishes}`;
  }
  const cart = cartSchema.safeParse(data);
  if ((name === "add_to_cart" || name === "view_cart") && cart.success) {
    const items = cart.data.items.map((item) => `${item.quantity}× ${item.dish_id} ${item.name}`).join(", ");
    return `Earlier cart, shortened: ${items || "empty"}. Total ₹${cart.data.total}.`;
  }
  // Order, preview and tracking results are small enough to keep as they are.
  return content;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
