import type { Allergen, Diet, VegType } from "@twiggy/shared";

type Eater = { diet: Diet; allergens: readonly Allergen[] };
type DishFacts = { vegType: VegType; jainFriendly: boolean; allergens: readonly Allergen[] };

const meatOrEgg = (dish: DishFacts) =>
  dish.vegType === "nonveg" ? "contains meat or fish" : dish.vegType === "egg" ? "contains egg" : null;

const DIET_RULES: Record<Diet, (dish: DishFacts) => string | null> = {
  veg: meatOrEgg,
  eggetarian: (dish) => (dish.vegType === "nonveg" ? "contains meat or fish" : null),
  nonveg: () => null,
  jain: (dish) => meatOrEgg(dish) ?? (dish.jainFriendly ? null : "not Jain-friendly"),
};

// The single diet and allergen rule: search, menus, the cart and checkout all ask it. An empty list means allowed.
export function dishBlockReasons(eater: Eater, dish: DishFacts): string[] {
  const reasons: string[] = [];
  const dietReason = DIET_RULES[eater.diet](dish);
  if (dietReason) reasons.push(dietReason);
  const clashes = dish.allergens.filter((allergen) => eater.allergens.includes(allergen));
  if (clashes.length > 0) reasons.push(`contains ${clashes.join(", ")}`);
  return reasons;
}
