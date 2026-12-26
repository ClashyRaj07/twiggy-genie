import type { Cart, Order } from "@twiggy/shared";
import type { ConfirmRequest } from "./confirmation-gate";

// One server-sent event from /api/genie/chat. Together they drive the chat, the tool-call trace, the live cart panel
// and the confirmation card.
export type GenieEvent =
  | { type: "text"; delta: string }
  | { type: "tool_call"; id: string; name: string; args: Record<string, unknown> }
  | { type: "tool_result"; id: string; name: string; ok: boolean; summary: string }
  | { type: "cart"; cart: Cart }
  | { type: "order"; order: Order }
  | { type: "confirm"; request: ConfirmRequest }
  | { type: "done" }
  | { type: "error"; message: string };
