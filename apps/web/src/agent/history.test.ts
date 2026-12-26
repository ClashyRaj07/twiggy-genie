import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import type { SearchResult } from "@twiggy/shared";
import { describe, expect, it } from "vitest";
import { modelView } from "./history";

const result = (name: string): SearchResult => ({
  restaurants: [
    {
      id: "R109",
      name,
      city: "Bengaluru",
      cuisine: "Street Food",
      description: "Street food favourites in Bengaluru, cooked fresh.",
      rating: 4.5,
      price_band: 1,
      open_hours: "10:00-23:00",
      is_open: true,
      distance_km: 3.1,
      eta_minutes: 25,
      dishes: [
        {
          id: "D2001",
          name: "Pani Puri (Regular)",
          veg_type: "veg",
          jain_friendly: false,
          spice_level: 3,
          allergens: ["gluten"],
          price: 92,
          prep_minutes: 12,
          eta_minutes: 25,
          rating: 4.4,
        },
      ],
    },
  ],
});

const search = (id: string, data: SearchResult) => [
  new AIMessage({ content: "", tool_calls: [{ id, name: "search_restaurants", args: {} }] }),
  new ToolMessage({ tool_call_id: id, name: "search_restaurants", content: JSON.stringify(data) }),
];

describe("modelView", () => {
  it("shortens earlier search results but keeps every restaurant and dish id, name and price", () => {
    const messages = [
      new HumanMessage("pani puri options"),
      ...search("call_1", result("Urban Junction 109")),
      new AIMessage("Here are the options."),
      new HumanMessage("other restaurants?"),
    ];

    const shortened = String(modelView(messages)[2]?.content);
    expect(shortened).toContain("R109 Urban Junction 109 (Street Food, 25 min): D2001 Pani Puri (Regular) ₹92");
    expect(shortened).not.toContain("cooked fresh");
    expect(String(messages[2]?.content)).toContain("cooked fresh");
  });

  it("keeps the current turn's results whole", () => {
    const messages = [new HumanMessage("pani puri"), ...search("call_1", result("Urban Junction 109"))];
    expect(modelView(messages)[2]?.content).toBe(JSON.stringify(result("Urban Junction 109")));
  });

  it("keeps earlier refusals, which say what did not happen", () => {
    const refused = new ToolMessage({
      tool_call_id: "call_1",
      name: "place_order",
      status: "error",
      content: "not confirmed",
    });
    const view = modelView([new HumanMessage("order it"), refused, new HumanMessage("make it two")]);
    expect(view[1]?.content).toBe("not confirmed");
  });
});
