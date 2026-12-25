import type { Allergen, City, Diet, VegType } from "@twiggy/shared";
import { AppError } from "../errors.js";
import { dishBlockReasons } from "./dietary-rules.js";

type Customer = { city: City; diet: Diet; allergens: readonly Allergen[] };
type Restaurant = { name: string; city: City; isOpen: boolean };
type Dish = { id: string; name: string; vegType: VegType; jainFriendly: boolean; allergens: readonly Allergen[] };

// Whether this customer may order these dishes from this restaurant. Checked when a dish is added to the cart, again
// at preview and again when the order is placed, so a profile or restaurant change in between cannot slip through.
export function assertCanOrder(customer: Customer, restaurant: Restaurant, dishes: readonly Dish[]): void {
  if (!restaurant.isOpen) {
    throw new AppError(409, "restaurant_closed", `${restaurant.name} is closed and is not taking orders.`);
  }
  if (restaurant.city !== customer.city) {
    throw new AppError(
      409,
      "restaurant_out_of_area",
      `${restaurant.name} is in ${restaurant.city}, but your delivery address is in ${customer.city}.`,
    );
  }
  for (const dish of dishes) {
    const reasons = dishBlockReasons(customer, dish);
    if (reasons.length > 0) {
      throw new AppError(
        422,
        "dish_not_allowed",
        `${dish.name} (${dish.id}) is not allowed for your profile: ${reasons.join("; ")}.`,
      );
    }
  }
}
