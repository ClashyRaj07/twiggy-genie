import { z } from "zod";

// Every error code a client can receive. The Commerce API sends all but the last two; the MCP server adds those when
// it cannot get a usable answer from the API.
export const ERROR_CODES = [
  "invalid_request",
  "unauthorized",
  "not_found",
  "internal_error",
  "email_taken",
  "invalid_credentials",
  "catalogue_unavailable",
  "restaurant_not_found",
  "dish_not_found",
  "dish_not_allowed",
  "restaurant_closed",
  "restaurant_out_of_area",
  "cart_has_other_restaurant",
  "cart_empty",
  "confirmation_not_found",
  "confirmation_expired",
  "cart_changed",
  "reconfirmation_required",
  "order_not_found",
  "order_not_cancellable",
  "commerce_api_unavailable",
  "commerce_api_error",
] as const;

export const errorResponseSchema = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES),
    message: z.string(),
    issues: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  }),
});

export type ErrorCode = (typeof ERROR_CODES)[number];
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
