import { z } from "zod";

// In lifecycle order; CANCELLED ends an order early.
export const ORDER_STATUSES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;

export const orderIdSchema = z.uuid();

// There is deliberately no address field: an order always goes to the address on the user's profile.
export const placeOrderRequestSchema = z.object({
  confirmation_id: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .describe("The confirmation_id from the order preview the user approved"),
  reconfirmed: z
    .boolean()
    .default(false)
    .describe("true only when the preview said needs_reconfirmation and the user then confirmed the total again"),
});

const orderRestaurantSchema = z.object({ id: z.string(), name: z.string() });

const orderItemSchema = z.object({
  dish_id: z.string(),
  name: z.string(),
  price: z.number().int(),
  quantity: z.number().int(),
  line_total: z.number().int(),
});

export const orderPreviewSchema = z.object({
  confirmation_id: z.string(),
  expires_at: z.iso.datetime(),
  restaurant: orderRestaurantSchema,
  items: z.array(orderItemSchema),
  total: z.number().int(),
  eta_minutes: z.number().int(),
  delivery_address: z.string(),
  needs_reconfirmation: z.boolean(),
  reconfirmation_reasons: z.array(z.string()),
});

export const orderSchema = z.object({
  id: z.uuid(),
  status: z.enum(ORDER_STATUSES),
  restaurant: orderRestaurantSchema,
  items: z.array(orderItemSchema),
  total: z.number().int(),
  eta_minutes: z.number().int(),
  delivery_address: z.string(),
  placed_at: z.iso.datetime(),
  expected_delivery_at: z.iso.datetime().nullable(),
  can_cancel: z.boolean(),
  timeline: z.array(z.object({ status: z.enum(ORDER_STATUSES), at: z.iso.datetime() })),
});

export const orderListSchema = z.object({ orders: z.array(orderSchema) });

export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type PlaceOrderRequest = z.infer<typeof placeOrderRequestSchema>;
export type OrderPreview = z.infer<typeof orderPreviewSchema>;
export type Order = z.infer<typeof orderSchema>;
export type OrderList = z.infer<typeof orderListSchema>;
