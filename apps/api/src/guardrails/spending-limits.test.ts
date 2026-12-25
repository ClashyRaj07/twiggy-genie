import { describe, expect, it } from "vitest";
import { reconfirmationReasons } from "./spending-limits.js";

describe("reconfirmationReasons", () => {
  it("needs no second yes within the budget and up to ₹2,000", () => {
    expect(reconfirmationReasons(500, 500)).toEqual([]);
    expect(reconfirmationReasons(2000, null)).toEqual([]);
  });

  it("asks again above the user's budget", () => {
    expect(reconfirmationReasons(650, 500)).toEqual(["₹650 is above your ₹500 budget"]);
  });

  it("asks again above ₹2,000 even without a budget", () => {
    expect(reconfirmationReasons(2001, null)).toEqual(["₹2,001 is above ₹2,000"]);
  });

  it("gives both reasons when both limits are passed", () => {
    expect(reconfirmationReasons(2350, 500)).toEqual(["₹2,350 is above your ₹500 budget", "₹2,350 is above ₹2,000"]);
  });
});
