import type { McpServer } from "@modelcontextprotocol/server";
import {
  orderIdSchema,
  orderListSchema,
  orderPreviewSchema,
  orderSchema,
  placeOrderRequestSchema,
} from "@twiggy/shared";
import { z } from "zod";
import type { CommerceApi } from "../../commerce-api.js";
import { respond } from "../tool-result.js";

export function registerOrderTools(server: McpServer, api: CommerceApi): void {
  server.registerTool(
    "preview_order",
    {
      description:
        "Prepare the cart for ordering. Returns a confirmation_id, valid for 10 minutes, with the items, total, ETA " +
        "and delivery address. Show this summary to the user and wait for an explicit yes before place_order.",
      outputSchema: orderPreviewSchema,
      annotations: { openWorldHint: false },
    },
    () => respond(() => api(orderPreviewSchema, "POST", "/orders/preview")),
  );

  server.registerTool(
    "place_order",
    {
      description:
        "Place the order the user approved, using the confirmation_id from preview_order. Fails if the id is " +
        "unknown or expired, or if the cart changed after the preview: preview again and show the user the new " +
        "summary. The food always goes to the address on the user's profile. Retrying with the same id never orders twice.",
      inputSchema: placeOrderRequestSchema,
      outputSchema: orderSchema,
      annotations: { idempotentHint: true, openWorldHint: false },
    },
    (request) => respond(() => api(orderSchema, "POST", "/orders", request)),
  );

  server.registerTool(
    "track_order",
    {
      description:
        "Status and timeline of an order: PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY, DELIVERED or CANCELLED. " +
        "Without order_id, returns the user's recent orders, newest first.",
      inputSchema: z.object({ order_id: orderIdSchema.optional().describe("Order id from place_order") }),
      outputSchema: orderListSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ order_id }) =>
      respond(async () =>
        order_id
          ? { orders: [await api(orderSchema, "GET", `/orders/${order_id}`)] }
          : api(orderListSchema, "GET", "/orders"),
      ),
  );

  server.registerTool(
    "cancel_order",
    {
      description:
        "Cancel an order. Allowed only while it is PLACED or ACCEPTED, before the kitchen starts preparing it.",
      inputSchema: z.object({ order_id: orderIdSchema.describe("Order id from place_order") }),
      outputSchema: orderSchema,
      annotations: { destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ order_id }) => respond(() => api(orderSchema, "POST", `/orders/${order_id}/cancel`)),
  );
}
