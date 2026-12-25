import { z } from "zod";
import { ALLERGENS, VEG_TYPES } from "./catalog.js";

// Sets the dish's quantity rather than adding to it, so "make it two" is a single call; 0 removes the dish.
export const cartItemUpdateSchema = z.object({
  quantity: z.number().int().min(0).max(20).default(1),
});

export const cartSchema = z.object({
  restaurant: z.object({ id: z.string(), name: z.string(), is_open: z.boolean() }).nullable(),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      veg_type: z.enum(VEG_TYPES),
      spice_level: z.number().int(),
      allergens: z.array(z.enum(ALLERGENS)),
      price: z.number().int(),
      quantity: z.number().int(),
      line_total: z.number().int(),
      // Non-empty only if the profile changed after the dish was added; checkout refuses such a cart.
      blocked_reasons: z.array(z.string()),
    }),
  ),
  total: z.number().int(),
  eta_minutes: z.number().int().nullable(),
  budget: z.number().int().nullable(),
  needs_reconfirmation: z.boolean(),
  reconfirmation_reasons: z.array(z.string()),
});

export type Cart = z.infer<typeof cartSchema>;
