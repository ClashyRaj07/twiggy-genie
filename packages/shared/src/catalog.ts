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

// Dataset ids in any casing: R001 to R120 and D0001 to D3000. A character class rather than the i flag, because
// JSON Schema patterns, which MCP clients read, cannot carry regex flags.
export const restaurantIdSchema = z
  .string()
  .trim()
  .regex(/^[Rr]\d{3}$/, "Restaurant ids look like R001")
  .transform((id) => id.toUpperCase());

export const dishIdSchema = z
  .string()
  .trim()
  .regex(/^[Dd]\d{4}$/, "Dish ids look like D0001")
  .transform((id) => id.toUpperCase());

// Query strings arrive as text, MCP tool arguments as JSON; both forms are accepted.
const flag = z.preprocess((value) => (value === "true" ? true : value === "false" ? false : value), z.boolean());

export const restaurantSearchSchema = z
  .object({
    city: citySchema.describe("City to search; defaults to the user's city"),
    cuisine: z.string().trim().min(1).describe("Cuisine, for example North Indian or Chinese"),
    query: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .describe("A dish, ingredient or restaurant name, such as biryani or paneer. Not adjectives like spicy or light"),
    veg_only: flag.describe("Only vegetarian dishes. The user's own diet is always applied anyway"),
    max_price: z.coerce
      .number()
      .int()
      .positive()
      .describe(
        "Highest price of a single dish, in rupees, when the user names one. Not their budget: Twiggy checks that at preview",
      ),
    min_rating: z.coerce.number().min(0).max(5).describe("Lowest restaurant rating, 0 to 5"),
    max_eta_minutes: z.coerce
      .number()
      .int()
      .positive()
      .describe("Latest acceptable delivery time in minutes (prep plus travel), only when the user asks for one"),
    min_spice: z.coerce
      .number()
      .int()
      .min(0)
      .max(5)
      .describe("Lowest spice level, 0 (mild) to 5 (very hot); spicy is 3 or more"),
    max_spice: z.coerce
      .number()
      .int()
      .min(0)
      .max(5)
      .describe("Highest spice level, 0 (mild) to 5 (very hot); mild is 2 or less"),
    include_closed: flag.describe("Also list closed restaurants, marked is_open: false. They cannot take orders"),
  })
  .partial()
  .extend({
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(20)
      .default(5)
      .describe("Most restaurants to return; raise it when the user wants more choices"),
  });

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
