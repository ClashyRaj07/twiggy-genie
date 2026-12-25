import { describe, expect, it } from "vitest";
import { distanceKm, travelMinutes } from "./delivery-eta.js";

describe("delivery ETA", () => {
  it("measures straight-line distance in kilometres", () => {
    const bengaluru = { lat: 12.968, lng: 77.587 };
    expect(distanceKm(bengaluru, bengaluru)).toBe(0);
    expect(distanceKm({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(111.19, 1);
  });

  it("allows three minutes per kilometre, rounded up to a whole minute", () => {
    expect(travelMinutes(0)).toBe(0);
    expect(travelMinutes(2.1)).toBe(7);
    expect(travelMinutes(10)).toBe(30);
  });
});
