import { describe, expect, it } from "vitest";
import { deliverySchedule, expectedDeliveryAt, reachedMilestones, SIMULATED_MINUTE_MS } from "./order-simulator.js";

const placedAt = new Date("2026-12-25T12:00:00.000Z");
const order = { placedAt, prepMinutes: 15, etaMinutes: 27 };
const atMinute = (simulatedMinutes: number) => new Date(placedAt.getTime() + simulatedMinutes * SIMULATED_MINUTE_MS);

describe("order simulator", () => {
  it("schedules every status from the order's prep time and ETA", () => {
    expect(deliverySchedule(order)).toEqual([
      { status: "PLACED", at: atMinute(0) },
      { status: "ACCEPTED", at: atMinute(1) },
      { status: "PREPARING", at: atMinute(3) },
      { status: "OUT_FOR_DELIVERY", at: atMinute(15) },
      { status: "DELIVERED", at: atMinute(27) },
    ]);
  });

  it("delivers a 27-minute order 4.5 real minutes after it was placed", () => {
    expect(expectedDeliveryAt(order)).toEqual(new Date("2026-12-25T12:04:30.000Z"));
  });

  it("reports the statuses reached so far", () => {
    const statuses = (minutes: number) =>
      reachedMilestones(order, atMinute(minutes)).map((milestone) => milestone.status);

    expect(statuses(0)).toEqual(["PLACED"]);
    expect(statuses(2)).toEqual(["PLACED", "ACCEPTED"]);
    expect(statuses(14.9)).toEqual(["PLACED", "ACCEPTED", "PREPARING"]);
    expect(statuses(15)).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"]);
    expect(statuses(60)).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
  });
});
