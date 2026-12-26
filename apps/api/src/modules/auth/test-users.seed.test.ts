import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestApp, type TestApp } from "../../testing/test-app.js";
import { seedTestUsers, TEST_USER_PASSWORD, TEST_USERS } from "./test-users.seed.js";

let app: TestApp;

beforeAll(async () => {
  app = await startTestApp();
});

afterAll(() => app.close());

describe("seedTestUsers", () => {
  it("creates the test logins once and leaves them alone on a second run", async () => {
    const emails = TEST_USERS.map((user) => user.email);

    expect(await seedTestUsers(app.db)).toEqual({ created: emails, existing: [] });
    expect(await seedTestUsers(app.db)).toEqual({ created: [], existing: emails });
  });

  it("lets each test user log in with the documented password and see their profile", async () => {
    for (const user of TEST_USERS) {
      const res = await app.request("/api/auth/login", {
        method: "POST",
        json: { email: user.email, password: TEST_USER_PASSWORD },
      });
      expect(res.status, user.email).toBe(200);
      expect(await res.json()).toMatchObject({
        email: user.email,
        diet: user.diet,
        allergens: user.allergens,
        city: user.city,
        budget: user.budget,
      });
    }
  });
});
