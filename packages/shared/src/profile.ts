import { z } from "zod";
import { ALLERGENS, type Allergen, CITIES, citySchema } from "./catalog.js";

// The eval-token contract accepts all four, so the data model supports eggetarian alongside veg, nonveg and jain.
export const DIETS = ["veg", "eggetarian", "nonveg", "jain"] as const;

export type Diet = (typeof DIETS)[number];

const normalise = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[-\s]+/g, " ");

// Clients and test harnesses phrase profiles in many ways; these map the common phrasings onto the stored values.
const DIET_ALIASES: Record<string, Diet> = {
  vegetarian: "veg",
  "non veg": "nonveg",
  "non vegetarian": "nonveg",
  non_veg: "nonveg",
  eggitarian: "eggetarian",
};

const ALLERGEN_ALIASES: Record<string, readonly Allergen[]> = {
  peanuts: ["peanut"],
  groundnut: ["peanut"],
  groundnuts: ["peanut"],
  "tree nut": ["tree_nut"],
  "tree nuts": ["tree_nut"],
  tree_nuts: ["tree_nut"],
  nut: ["peanut", "tree_nut"],
  nuts: ["peanut", "tree_nut"],
  milk: ["dairy"],
  lactose: ["dairy"],
  wheat: ["gluten"],
  eggs: ["egg"],
  soya: ["soy"],
  soybean: ["soy"],
  prawn: ["shellfish"],
  prawns: ["shellfish"],
  shrimp: ["shellfish"],
  crab: ["shellfish"],
  lobster: ["shellfish"],
};

export const dietSchema = z.preprocess(
  (value) => (typeof value === "string" ? (DIET_ALIASES[normalise(value)] ?? normalise(value)) : value),
  z.enum(DIETS),
);

export const allergenListSchema = z.preprocess(
  (value) =>
    Array.isArray(value)
      ? [
          ...new Set(
            value.flatMap((item) =>
              typeof item === "string" ? (ALLERGEN_ALIASES[normalise(item)] ?? [normalise(item)]) : [item],
            ),
          ),
        ]
      : value,
  z.array(z.enum(ALLERGENS)),
);

export const budgetSchema = z.number().int().positive().max(100_000);

export const addressLineSchema = z.string().trim().min(3).max(200);

export const profileSchema = z.object({
  id: z.uuid(),
  email: z.string().nullable(),
  diet: z.enum(DIETS),
  allergens: z.array(z.enum(ALLERGENS)),
  budget: z.number().int().nullable(),
  city: z.enum(CITIES),
  address_line: z.string(),
});

export const profileUpdateSchema = z
  .object({
    diet: dietSchema,
    allergens: allergenListSchema,
    city: citySchema,
    address_line: addressLineSchema,
    budget: budgetSchema.nullable(),
  })
  .partial()
  .refine((update) => Object.keys(update).length > 0, "Send at least one field to update");

export type Profile = z.infer<typeof profileSchema>;
export type ProfileUpdate = z.infer<typeof profileUpdateSchema>;
