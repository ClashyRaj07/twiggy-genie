import type { McpServer } from "@modelcontextprotocol/server";
import { cartItemUpdateSchema, cartSchema, dishIdSchema } from "@twiggy/shared";
import { z } from "zod";
import type { CommerceApi } from "../../commerce-api.js";
import { respond } from "../tool-result.js";

export function registerCartTools(server: McpServer, api: CommerceApi): void {
  server.registerTool(
    "add_to_cart",
    {
      description:
        "Set a dish's quantity in the cart. It replaces the current quantity rather than adding to it: use 2 for " +
        '"make it two" and 0 to remove a dish. A cart holds dishes from one restaurant at a time. Dishes that break ' +
        "the user's diet or allergens, and dishes from closed restaurants, are refused.",
      inputSchema: z.object({
        dish_id: dishIdSchema.describe("Dish id, for example D0001"),
        quantity: cartItemUpdateSchema.shape.quantity.describe("New quantity, 0 to 20; 0 removes the dish"),
      }),
      outputSchema: cartSchema,
      annotations: { idempotentHint: true, openWorldHint: false },
    },
    ({ dish_id, quantity }) => respond(() => api(cartSchema, "PUT", `/cart/items/${dish_id}`, { quantity })),
  );

  server.registerTool(
    "view_cart",
    {
      description:
        "The cart: dishes, total, delivery ETA, and whether the total needs a second confirmation because it is " +
        "above the user's budget or above ₹2,000.",
      outputSchema: cartSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => respond(() => api(cartSchema, "GET", "/cart")),
  );
}
