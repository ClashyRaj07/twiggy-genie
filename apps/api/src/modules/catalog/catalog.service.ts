import type { City, Dish, Menu, Restaurant, RestaurantSearch, SearchResult } from "@twiggy/shared";
import { and, avg, eq } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { dishes, restaurants, type User } from "../../db/schema.js";
import { AppError } from "../../errors.js";
import { dishBlockReasons } from "../../guardrails/dietary-rules.js";
import { distanceKm, travelMinutes } from "./delivery-eta.js";

type RestaurantRow = typeof restaurants.$inferSelect;
type DishRow = typeof dishes.$inferSelect;

// Enough to choose from, while keeping each result small for the models reading it.
const DISHES_PER_RESTAURANT = 3;

export async function searchRestaurants(db: Database, user: User, search: RestaurantSearch): Promise<SearchResult> {
  const rows = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(
      and(
        eq(restaurants.city, search.city ?? user.city),
        search.include_closed ? undefined : eq(restaurants.isOpen, true),
      ),
    );

  // Dishes the user must not eat never appear in results, whatever the filters ask for.
  const candidates = rows.filter(
    ({ dish, restaurant }) => matchesFilters(search, dish, restaurant) && dishBlockReasons(user, dish).length === 0,
  );

  const matches = new Map<string, { restaurant: RestaurantRow; distance: number; dishes: Dish[] }>();
  for (const { dish, restaurant } of search.query ? matchQuery(candidates, search.query) : candidates) {
    const distance = distanceKm(user, restaurant);
    const etaMinutes = dish.prepMinutes + travelMinutes(distance);
    if (search.max_eta_minutes !== undefined && etaMinutes > search.max_eta_minutes) continue;

    const match = matches.get(restaurant.id) ?? { restaurant, distance, dishes: [] };
    match.dishes.push(toDish(dish, etaMinutes));
    matches.set(restaurant.id, match);
  }

  const results = [...matches.values()].map(({ restaurant, distance, dishes: matched }) => ({
    ...toRestaurant(restaurant, distance),
    eta_minutes: Math.min(...matched.map((dish) => dish.eta_minutes)),
    dishes: matched
      .sort((a, b) => a.eta_minutes - b.eta_minutes || b.rating - a.rating)
      .slice(0, DISHES_PER_RESTAURANT),
  }));
  results.sort((a, b) => b.rating - a.rating || a.eta_minutes - b.eta_minutes);
  return { restaurants: results.slice(0, search.limit) };
}

export async function getMenu(db: Database, user: User, restaurantId: string): Promise<Menu> {
  const [restaurant] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId));
  if (!restaurant) throw new AppError(404, "restaurant_not_found", `No restaurant with id ${restaurantId}.`);

  const menu = await db.select().from(dishes).where(eq(dishes.restaurantId, restaurantId)).orderBy(dishes.id);
  const distance = distanceKm(user, restaurant);
  const travel = travelMinutes(distance);
  return {
    restaurant: toRestaurant(restaurant, distance),
    dishes: menu.map((dish) => {
      const reasons = dishBlockReasons(user, dish);
      return { ...toDish(dish, dish.prepMinutes + travel), allowed: reasons.length === 0, blocked_reasons: reasons };
    }),
  };
}

// Users are located at their city's centre: the mean of that city's restaurant coordinates.
export async function cityCentre(db: Database, city: City): Promise<{ lat: number; lng: number }> {
  const [centre] = await db
    .select({ lat: avg(restaurants.lat), lng: avg(restaurants.lng) })
    .from(restaurants)
    .where(eq(restaurants.city, city));
  if (!centre?.lat || !centre.lng) {
    throw new AppError(503, "catalogue_unavailable", "The restaurant catalogue has not been loaded.");
  }
  return { lat: Number(centre.lat), lng: Number(centre.lng) };
}

function matchesFilters(search: RestaurantSearch, dish: DishRow, restaurant: RestaurantRow): boolean {
  if (search.cuisine && restaurant.cuisine.toLowerCase() !== search.cuisine.toLowerCase()) return false;
  if (search.veg_only && dish.vegType !== "veg") return false;
  if (search.max_price !== undefined && dish.priceRupees > search.max_price) return false;
  if (search.min_rating !== undefined && restaurant.rating < search.min_rating) return false;
  if (search.min_spice !== undefined && dish.spiceLevel < search.min_spice) return false;
  if (search.max_spice !== undefined && dish.spiceLevel > search.max_spice) return false;
  return true;
}

// A query names food first: dishes whose names contain every word ("paneer biryanis" finds Paneer Biryani). Only when
// no dish matches is it read as a restaurant name or cuisine, because restaurant names here say little about the food:
// "Biryani Express 31" serves desserts.
function matchQuery<Row extends { dish: DishRow; restaurant: RestaurantRow }>(rows: Row[], query: string): Row[] {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => (word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word));
  const mentions = (text: string) => words.every((word) => text.toLowerCase().includes(word));
  const byDish = rows.filter(({ dish }) => mentions(dish.name));
  return byDish.length > 0
    ? byDish
    : rows.filter(({ restaurant }) => mentions(restaurant.name) || mentions(restaurant.cuisine));
}

function toRestaurant(restaurant: RestaurantRow, distance: number): Restaurant {
  return {
    id: restaurant.id,
    name: restaurant.name,
    city: restaurant.city,
    cuisine: restaurant.cuisine,
    description: restaurant.description,
    rating: restaurant.rating,
    price_band: restaurant.priceBand,
    open_hours: restaurant.openHours,
    is_open: restaurant.isOpen,
    distance_km: Math.round(distance * 10) / 10,
  };
}

function toDish(dish: DishRow, etaMinutes: number): Dish {
  return {
    id: dish.id,
    name: dish.name,
    veg_type: dish.vegType,
    jain_friendly: dish.jainFriendly,
    spice_level: dish.spiceLevel,
    allergens: dish.allergens,
    price: dish.priceRupees,
    prep_minutes: dish.prepMinutes,
    eta_minutes: etaMinutes,
    rating: dish.rating,
  };
}
