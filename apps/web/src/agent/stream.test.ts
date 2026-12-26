import { AIMessage, HumanMessage } from "@langchain/core/messages";
import { tool } from "@langchain/core/tools";
import { Command, MemorySaver } from "@langchain/langgraph";
import type { Cart, OrderPreview } from "@twiggy/shared";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { GenieEvent } from "./events";
import { createGenieGraph } from "./genie-graph";
import { genieEvents } from "./stream";

const cart: Cart = {
  restaurant: { id: "R001", name: "Udupi Grand", is_open: true },
  items: [
    {
      dish_id: "D0001",
      name: "Masala Dosa",
      veg_type: "veg",
      spice_level: 1,
      allergens: [],
      price: 120,
      quantity: 2,
      line_total: 240,
      blocked_reasons: [],
    },
  ],
  total: 240,
  eta_minutes: 25,
  budget: null,
  needs_reconfirmation: false,
  reconfirmation_reasons: [],
};

const preview: OrderPreview = {
  confirmation_id: "cnf_previewed",
  expires_at: "2026-12-25T12:10:00.000Z",
  restaurant: { id: "R001", name: "Udupi Grand" },
  items: [{ dish_id: "D0001", name: "Masala Dosa", price: 120, quantity: 2, line_total: 240 }],
  total: 240,
  eta_minutes: 25,
  delivery_address: "Bengaluru city centre",
  needs_reconfirmation: false,
  reconfirmation_reasons: [],
};

const call = (name: string, args: Record<string, unknown> = {}) =>
  new AIMessage({ content: "", tool_calls: [{ id: `call_${name}`, name, args }] });

function genie(replies: AIMessage[]) {
  const tools = [
    tool(async () => JSON.stringify(cart), {
      name: "add_to_cart",
      schema: z.object({ dish_id: z.string(), quantity: z.number() }),
    }),
    tool(async () => JSON.stringify(preview), { name: "preview_order", schema: z.object({}) }),
    tool(async () => JSON.stringify({ id: "order-1" }), { name: "place_order", schema: z.object({}) }),
  ];
  const model = { invoke: async () => replies.shift() ?? new AIMessage("Out of replies") };
  return createGenieGraph({ model, tools, systemPrompt: "test", checkpointer: new MemorySaver() });
}

async function collect(stream: AsyncIterable<unknown>): Promise<GenieEvent[]> {
  const events: GenieEvent[] = [];
  for await (const event of genieEvents(stream)) events.push(event);
  return events;
}

describe("genieEvents", () => {
  it("reports tool calls, their outcomes and the updated cart, then pauses with the confirmation card", async () => {
    const graph = genie([
      call("add_to_cart", { dish_id: "D0001", quantity: 2 }),
      call("preview_order"),
      call("place_order", { confirmation_id: "cnf_previewed" }),
    ]);
    const config = {
      configurable: { thread_id: "t1" },
      streamMode: ["messages", "updates"] as ("messages" | "updates")[],
    };

    const events = await collect(await graph.stream({ messages: [new HumanMessage("two dosas")] }, config));

    expect(events).toContainEqual({
      type: "tool_call",
      id: "call_add_to_cart",
      name: "add_to_cart",
      args: { dish_id: "D0001", quantity: 2 },
    });
    expect(events).toContainEqual({
      type: "tool_result",
      id: "call_add_to_cart",
      name: "add_to_cart",
      ok: true,
      summary: "2 items in the cart, ₹240",
    });
    expect(events).toContainEqual({ type: "cart", cart });
    expect(events).toContainEqual({ type: "confirm", request: { kind: "confirm_order", preview } });
    expect(events.some((event) => event.type === "tool_result" && event.name === "place_order")).toBe(false);
  });

  it("streams the reply text once the user has answered", async () => {
    const graph = genie([call("preview_order"), new AIMessage("Your dosas are on the way.")]);
    const config = {
      configurable: { thread_id: "t2" },
      streamMode: ["messages", "updates"] as ("messages" | "updates")[],
    };
    await collect(await graph.stream({ messages: [new HumanMessage("two dosas")] }, config));

    const events = await collect(await graph.stream(new Command({ resume: { approved: true } }), config));
    const text = events.flatMap((event) => (event.type === "text" ? [event.delta] : [])).join("");
    expect(text).toBe("Your dosas are on the way.");
  });
});
