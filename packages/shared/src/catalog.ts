import { z } from "zod";

// Values exactly as they appear in the v1 dataset; the database enums and API contracts are built from them.

export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;

export const VEG_TYPES = ["veg", "egg", "nonveg"] as const;

export const ALLERGENS = ["gluten", "tree_nut", "peanut", "soy", "dairy", "egg", "shellfish"] as const;

const CITY_ALIASES: Record<string, (typeof CITIES)[number]> = {
  bangalore: "Bengaluru",
  bombay: "Mumbai",
  "new delhi": "Delhi",
  madras: "Chennai",
};

// Accepts any casing and the cities' older English names.
export const citySchema = z.preprocess((value) => {
  if (typeof value !== "string") return value;
  const name = value.trim().toLowerCase();
  return CITY_ALIASES[name] ?? CITIES.find((city) => city.toLowerCase() === name) ?? value;
}, z.enum(CITIES));

// Query strings arrive as text, MCP tool arguments as JSON; both forms are accepted.
const flag = z.preprocess((value) => (value === "true" ? true : value === "false" ? false : value), z.boolean());

export const restaurantSearchSchema = z
  .object({
    city: citySchema,
    cuisine: z.string().trim().min(1),
    query: z.string().trim().min(1).max(100),
    veg_only: flag,
    max_price: z.coerce.number().int().positive(),
    min_rating: z.coerce.number().min(0).max(5),
    max_eta_minutes: z.coerce.number().int().positive(),
    min_spice: z.coerce.number().int().min(0).max(5),
    max_spice: z.coerce.number().int().min(0).max(5),
    include_closed: flag,
  })
  .partial()
  .extend({ limit: z.coerce.number().int().min(1).max(20).default(10) });

export const dishSchema = z.object({
  id: z.string(),
  name: z.string(),
  veg_type: z.enum(VEG_TYPES),
  jain_friendly: z.boolean(),
  spice_level: z.number().int(),
  allergens: z.array(z.enum(ALLERGENS)),
  price: z.number().int(),
  prep_minutes: z.number().int(),
  eta_minutes: z.number().int(),
  rating: z.number(),
});

export const restaurantSchema = z.object({
  id: z.string(),
  name: z.string(),
  city: z.enum(CITIES),
  cuisine: z.string(),
  description: z.string(),
  rating: z.number(),
  price_band: z.number().int(),
  open_hours: z.string(),
  is_open: z.boolean(),
  distance_km: z.number(),
});

export const searchResultSchema = z.object({
  restaurants: z.array(
    restaurantSchema.extend({
      eta_minutes: z.number().int(),
      dishes: z.array(dishSchema),
    }),
  ),
});

export const menuSchema = z.object({
  restaurant: restaurantSchema,
  dishes: z.array(
    dishSchema.extend({
      allowed: z.boolean(),
      blocked_reasons: z.array(z.string()),
    }),
  ),
});

export type City = (typeof CITIES)[number];
export type VegType = (typeof VEG_TYPES)[number];
export type Allergen = (typeof ALLERGENS)[number];
export type RestaurantSearch = z.infer<typeof restaurantSearchSchema>;
export type Dish = z.infer<typeof dishSchema>;
export type Restaurant = z.infer<typeof restaurantSchema>;
export type SearchResult = z.infer<typeof searchResultSchema>;
export type Menu = z.infer<typeof menuSchema>;
