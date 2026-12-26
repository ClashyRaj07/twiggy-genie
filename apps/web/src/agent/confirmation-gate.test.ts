import { AIMessage, type BaseMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { tool } from "@langchain/core/tools";
import { Command, MemorySaver } from "@langchain/langgraph";
import type { OrderPreview } from "@twiggy/shared";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { type ConfirmRequest, isApproval } from "./confirmation-gate";
import { createGenieGraph } from "./genie-graph";

const preview = (overrides: Partial<OrderPreview> = {}): OrderPreview => ({
  confirmation_id: "cnf_previewed",
  expires_at: "2026-12-25T12:10:00.000Z",
  restaurant: { id: "R001", name: "Udupi Grand" },
  items: [{ dish_id: "D0001", name: "Masala Dosa", price: 120, quantity: 1, line_total: 120 }],
  total: 120,
  eta_minutes: 25,
  delivery_address: "Bengaluru city centre",
  needs_reconfirmation: false,
  reconfirmation_reasons: [],
  ...overrides,
});

const expensive = preview({
  total: 2500,
  needs_reconfirmation: true,
  reconfirmation_reasons: ["₹2,500 is above ₹2,000"],
});

// One model step calling the given tools, in order.
const calls = (...tools: [name: string, args?: Record<string, unknown>][]) =>
  new AIMessage({
    content: "",
    tool_calls: tools.map(([name, args = {}]) => ({ id: `call_${name}`, name, args })),
  });

// A model that replies with the given messages in order, recording what it was shown each time.
function scriptedModel(replies: AIMessage[]) {
  const seen: BaseMessage[][] = [];
  return {
    seen,
    invoke: async (messages: BaseMessage[]) => {
      seen.push(messages);
      const reply = replies.shift();
      if (!reply) throw new Error("The scripted model ran out of replies");
      return reply;
    },
  };
}

function setup(replies: AIMessage[], orderPreview = preview()) {
  const placed: Record<string, unknown>[] = [];
  const tools = [
    tool(async () => JSON.stringify(orderPreview), { name: "preview_order", schema: z.object({}) }),
    tool(
      async (args) => {
        placed.push(args);
        return JSON.stringify({ id: "order-1", status: "PLACED" });
      },
      { name: "place_order", schema: z.object({ confirmation_id: z.string(), reconfirmed: z.boolean().optional() }) },
    ),
  ];
  const model = scriptedModel(replies);
  const graph = createGenieGraph({ model, tools, systemPrompt: "test", checkpointer: new MemorySaver() });
  const config = { configurable: { thread_id: "thread-1" } };

  const pending = async () => {
    const state = await graph.getState(config);
    return state.tasks.flatMap((task) => task.interrupts.map((pause) => pause.value as ConfirmRequest));
  };
  const say = (text: string) => graph.invoke({ messages: [new HumanMessage(text)] }, config);
  const answer = (approved: boolean, message?: string) =>
    graph.invoke(new Command({ resume: { approved, message } }), config);
  return { placed, model, pending, say, answer };
}

describe("confirmation gate", () => {
  it("shows the card as soon as an order is previewed, and places it only after a yes", async () => {
    const genie = setup([calls(["preview_order"]), new AIMessage("Done!")]);

    await genie.say("one masala dosa");
    expect(genie.placed).toEqual([]);
    expect(await genie.pending()).toEqual([{ kind: "confirm_order", preview: preview() }]);

    await genie.answer(true);
    expect(genie.placed).toEqual([{ confirmation_id: "cnf_previewed", reconfirmed: false }]);
    expect(await genie.pending()).toEqual([]);
  });

  it("ends the turn without placing when the card gets a plain no", async () => {
    const genie = setup([calls(["preview_order"])]);

    await genie.say("one masala dosa");
    const result = await genie.answer(false);
    expect(genie.placed).toEqual([]);
    expect(await genie.pending()).toEqual([]);
    expect(result.messages.at(-1)?.content).toContain("I haven't placed the order");
  });

  it("passes a typed change back to the model as the user's next message", async () => {
    const genie = setup([calls(["preview_order"]), new AIMessage("Two it is.")]);

    await genie.say("one masala dosa");
    await genie.answer(false, "make it two");
    expect(genie.placed).toEqual([]);
    const said = genie.model.seen.at(-1)?.at(-1);
    expect(HumanMessage.isInstance(said) && said.content).toBe("make it two");
  });

  it("routes place_order through the same card when the model calls it", async () => {
    const genie = setup([
      calls(["preview_order"], ["place_order", { confirmation_id: "cnf_previewed" }]),
      new AIMessage("Done!"),
    ]);

    await genie.say("one masala dosa");
    expect(genie.placed).toEqual([]);
    expect(await genie.pending()).toEqual([{ kind: "confirm_order", preview: preview() }]);

    await genie.answer(true);
    expect(genie.placed).toEqual([{ confirmation_id: "cnf_previewed", reconfirmed: false }]);
  });

  it("tells the model when a place_order it called was declined, with the user's words", async () => {
    const genie = setup([calls(["preview_order"], ["place_order"]), new AIMessage("Sure.")]);

    await genie.say("one masala dosa");
    await genie.answer(false, "make it two");

    expect(genie.placed).toEqual([]);
    const [refused, said] = genie.model.seen.at(-1)?.slice(-2) ?? [];
    expect(ToolMessage.isInstance(refused) && refused.status).toBe("error");
    expect(String(refused?.content)).toContain("did not confirm the order, so nothing was placed");
    expect(HumanMessage.isInstance(said) && said.content).toBe("make it two");
  });

  it("does not offer a declined preview again", async () => {
    const genie = setup([calls(["preview_order"], ["place_order"]), new AIMessage("No problem.")]);

    await genie.say("one masala dosa");
    await genie.answer(false);
    expect(genie.placed).toEqual([]);
    expect(await genie.pending()).toEqual([]);
  });

  it("asks a second time above the budget or ₹2,000, and only then sets reconfirmed", async () => {
    // The model tries to set reconfirmed itself; the gate decides that, not the model.
    const genie = setup(
      [
        calls(["preview_order"], ["place_order", { confirmation_id: "cnf_previewed", reconfirmed: true }]),
        new AIMessage("Done!"),
      ],
      expensive,
    );

    await genie.say("ten biryanis");
    await genie.answer(true);
    expect(genie.placed).toEqual([]);
    expect(await genie.pending()).toEqual([{ kind: "reconfirm_order", preview: expensive }]);

    await genie.answer(true);
    expect(genie.placed).toEqual([{ confirmation_id: "cnf_previewed", reconfirmed: true }]);
  });

  it("places nothing when the second confirmation is declined", async () => {
    const genie = setup([calls(["preview_order"])], expensive);

    await genie.say("ten biryanis");
    await genie.answer(true);
    await genie.answer(false);
    expect(genie.placed).toEqual([]);
  });

  it("sends the previewed confirmation id, whatever id the model passes", async () => {
    const genie = setup([
      calls(["preview_order"], ["place_order", { confirmation_id: "cnf_made_up" }]),
      new AIMessage("Done!"),
    ]);

    await genie.say("one masala dosa");
    await genie.answer(true);
    expect(genie.placed).toEqual([{ confirmation_id: "cnf_previewed", reconfirmed: false }]);
  });

  it("refuses place_order when there is no preview to confirm", async () => {
    const genie = setup([
      calls(["place_order", { confirmation_id: "cnf_made_up" }]),
      new AIMessage("Let me preview first."),
    ]);

    await genie.say("just order it");
    expect(await genie.pending()).toEqual([]);
    expect(genie.placed).toEqual([]);
    expect(String(genie.model.seen.at(-1)?.at(-1)?.content)).toContain("no order preview to confirm");
  });
});

describe("isApproval", () => {
  it("accepts a plain yes in English or Hinglish", () => {
    for (const text of ["Yes", "yes please!", "OK", "go ahead", "haan", "Haan ji", "theek hai", "order kar do"]) {
      expect(isApproval(text), text).toBe(true);
    }
  });

  it("treats anything else as not yet", () => {
    for (const text of ["yes but make it two", "no", "wait", "make it less spicy", "nahi", "yesterday"]) {
      expect(isApproval(text), text).toBe(false);
    }
  });
});
