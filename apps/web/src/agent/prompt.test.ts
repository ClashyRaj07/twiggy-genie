import { describe, expect, it } from "vitest";
import type { GenieContext } from "./context";
import { genieSystemPrompt } from "./prompt";

const context: GenieContext = {
  profile: {
    id: "00000000-0000-4000-8000-000000000000",
    email: "priya.veg@twiggy.test",
    diet: "veg",
    allergens: ["peanut"],
    budget: 500,
    city: "Bengaluru",
    address_line: "12 MG Road, Bengaluru",
  },
  mealTime: "lunch",
  localTime: "Saturday 1:30 pm",
  weather: "28°C, partly cloudy",
  nearby: {
    cuisines: ["North Indian", "South Indian"],
    highlights: ["Masala Dosa (South Indian) at Udupi Grand, ₹120"],
  },
};

describe("genieSystemPrompt", () => {
  it("grounds suggestions in what Twiggy actually has near the user", () => {
    const prompt = genieSystemPrompt(context);

    expect(prompt).toContain("Cuisines open in Bengaluru that suit the user: North Indian, South Indian");
    expect(prompt).toContain("Masala Dosa (South Indian) at Udupi Grand, ₹120");
    expect(prompt).toContain("Never suggest food from general knowledge");
  });

  it("says so when nothing open suits the user", () => {
    const prompt = genieSystemPrompt({ ...context, nearby: { cuisines: [], highlights: [] } });
    expect(prompt).toContain("Nothing open in Bengaluru suits the user right now.");
  });

  it("carries the user's diet, allergies, budget and address", () => {
    const prompt = genieSystemPrompt(context);
    expect(prompt).toContain("Diet: veg. Allergies: peanut. Budget: ₹500 per order.");
    expect(prompt).toContain("Delivery address: 12 MG Road, Bengaluru.");
  });
});
