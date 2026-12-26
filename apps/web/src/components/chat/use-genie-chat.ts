"use client";

import type { Cart, Order } from "@twiggy/shared";
import { useCallback, useState } from "react";
import type { ConfirmRequest } from "@/agent/confirmation-gate";
import type { GenieEvent } from "@/agent/events";

export type ToolStep = {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: "running" | "ok" | "error";
  summary?: string;
};

// One exchange: what the user said, the tools Genie used and what it replied.
export type Turn = { id: string; said: string; reply: string; steps: ToolStep[]; failed?: string };

type TurnBody = { message: string } | { confirm: { approved: boolean } };

export function useGenieChat(initialCart: Cart) {
  // A new conversation per page load; the server scopes it to the signed-in user.
  const [threadId, setThreadId] = useState(() => crypto.randomUUID());
  const [turns, setTurns] = useState<Turn[]>([]);
  const [cart, setCart] = useState(initialCart);
  const [confirmation, setConfirmation] = useState<ConfirmRequest | null>(null);
  const [lastOrder, setLastOrder] = useState<Order | null>(null);
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async (body: TurnBody, said: string) => {
      const turnId = crypto.randomUUID();
      const update = (change: (turn: Turn) => Turn) =>
        setTurns((all) => all.map((turn) => (turn.id === turnId ? change(turn) : turn)));
      setBusy(true);
      setConfirmation(null);
      setTurns((all) => [...all, { id: turnId, said, reply: "", steps: [] }]);

      try {
        const res = await fetch("/api/genie/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ thread_id: threadId, ...body }),
        });
        if (res.status === 401) {
          window.location.assign("/login");
          return;
        }
        if (!res.ok || !res.body) throw new Error(`Genie answered with HTTP ${res.status}`);

        for await (const event of readEvents(res.body)) {
          switch (event.type) {
            case "text":
              update((turn) => ({ ...turn, reply: turn.reply + event.delta }));
              break;
            case "tool_call":
              update((turn) => ({
                ...turn,
                steps: [...turn.steps, { id: event.id, name: event.name, args: event.args, status: "running" }],
              }));
              break;
            case "tool_result":
              update((turn) => ({
                ...turn,
                steps: turn.steps.map((step) =>
                  step.id === event.id ? { ...step, status: event.ok ? "ok" : "error", summary: event.summary } : step,
                ),
              }));
              break;
            case "cart":
              setCart(event.cart);
              break;
            case "order":
              setLastOrder(event.order);
              if (event.order.status === "PLACED") setCart(emptyCart(cart.budget));
              break;
            case "confirm":
              setConfirmation(event.request);
              break;
            case "error":
              update((turn) => ({ ...turn, failed: event.message }));
              break;
            case "done":
              break;
          }
        }
      } catch {
        update((turn) => ({ ...turn, failed: "Genie could not be reached. Check your connection and try again." }));
      } finally {
        setBusy(false);
      }
    },
    [threadId, cart.budget],
  );

  return {
    turns,
    cart,
    confirmation,
    lastOrder,
    busy,
    send: (message: string) => run({ message }, message),
    answer: (approved: boolean) => run({ confirm: { approved } }, approved ? "Yes, place the order" : "Not now"),
    startOver: () => {
      setThreadId(crypto.randomUUID());
      setTurns([]);
      setConfirmation(null);
    },
  };
}

// Parses the server-sent event stream of one chat turn.
async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<GenieEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split("\n\n");
    buffer = events.pop() ?? "";
    for (const event of events) {
      const data = event.split("\n").find((line) => line.startsWith("data: "));
      if (data) yield JSON.parse(data.slice("data: ".length)) as GenieEvent;
    }
  }
}

function emptyCart(budget: number | null): Cart {
  return {
    restaurant: null,
    items: [],
    total: 0,
    eta_minutes: null,
    budget,
    needs_reconfirmation: false,
    reconfirmation_reasons: [],
  };
}
