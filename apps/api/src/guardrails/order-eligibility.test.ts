import { describe, expect, it } from "vitest";
import { AppError } from "../errors.js";
import { assertCanOrder } from "./order-eligibility.js";

const customer = { city: "Bengaluru", diet: "veg", allergens: ["peanut"] } as const;
const restaurant = { name: "Udupi Grand", city: "Bengaluru", isOpen: true } as const;
const dosa = { id: "D0001", name: "Masala Dosa", vegType: "veg", jainFriendly: false, allergens: [] } as const;

// The error code assertCanOrder refuses with, or null when it allows the order.
function refusal(order: () => void): string | null {
  try {
    order();
    return null;
  } catch (error) {
    return error instanceof AppError ? error.code : "unexpected_error";
  }
}

describe("assertCanOrder", () => {
  it("allows a dish that fits the customer from an open restaurant in their city", () => {
    expect(refusal(() => assertCanOrder(customer, restaurant, [dosa]))).toBeNull();
  });

  it("refuses a closed restaurant", () => {
    expect(refusal(() => assertCanOrder(customer, { ...restaurant, isOpen: false }, [dosa]))).toBe("restaurant_closed");
  });

  it("refuses a restaurant in another city", () => {
    expect(refusal(() => assertCanOrder(customer, { ...restaurant, city: "Pune" }, [dosa]))).toBe(
      "restaurant_out_of_area",
    );
  });

  it("refuses a dish with the customer's allergen or outside their diet", () => {
    const peanutChutney = { ...dosa, id: "D0002", name: "Peanut Chutney", allergens: ["peanut"] } as const;
    const chickenRoll = { ...dosa, id: "D0003", name: "Chicken Roll", vegType: "nonveg" } as const;

    expect(refusal(() => assertCanOrder(customer, restaurant, [dosa, peanutChutney]))).toBe("dish_not_allowed");
    expect(refusal(() => assertCanOrder(customer, restaurant, [chickenRoll]))).toBe("dish_not_allowed");
  });
});
