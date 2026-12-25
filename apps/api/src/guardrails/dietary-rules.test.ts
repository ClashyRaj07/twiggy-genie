import type { Allergen, Diet, VegType } from "@twiggy/shared";
import { describe, expect, it } from "vitest";
import { dishBlockReasons } from "./dietary-rules.js";

const dish = (vegType: VegType, jainFriendly = false, allergens: Allergen[] = []) => ({
  vegType,
  jainFriendly,
  allergens,
});

describe("dishBlockReasons", () => {
  it.each<[Diet, ReturnType<typeof dish>, string[]]>([
    ["veg", dish("veg"), []],
    ["veg", dish("egg"), ["contains egg"]],
    ["veg", dish("nonveg"), ["contains meat or fish"]],
    ["eggetarian", dish("egg"), []],
    ["eggetarian", dish("nonveg"), ["contains meat or fish"]],
    ["nonveg", dish("nonveg"), []],
    ["jain", dish("veg", true), []],
    ["jain", dish("veg", false), ["not Jain-friendly"]],
    ["jain", dish("egg", true), ["contains egg"]],
  ])("a %s user and a %o dish give %o", (diet, candidate, expected) => {
    expect(dishBlockReasons({ diet, allergens: [] }, candidate)).toEqual(expected);
  });

  it("blocks a dish that contains any of the user's allergens, naming them", () => {
    expect(
      dishBlockReasons({ diet: "nonveg", allergens: ["peanut", "soy"] }, dish("nonveg", false, ["peanut", "dairy"])),
    ).toEqual(["contains peanut"]);
  });

  it("reports a diet break and an allergen together", () => {
    expect(dishBlockReasons({ diet: "veg", allergens: ["peanut"] }, dish("nonveg", false, ["peanut"]))).toEqual([
      "contains meat or fish",
      "contains peanut",
    ]);
  });
});
