import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestApp, type TestApp } from "../../testing/test-app.js";
import { signToken } from "./tokens.js";

let app: TestApp;

beforeAll(async () => {
  app = await startTestApp();
});

afterAll(() => app.close());

const account = {
  email: "Asha@Example.com",
  password: "correct horse battery",
  diet: "veg",
  allergens: ["Peanuts"],
  city: "bangalore",
  address_line: "12 MG Road",
};

const sessionCookie = (res: Response) => res.headers.get("set-cookie")?.split(";")[0] ?? "";

describe("sign-up, login and logout", () => {
  it("creates an account with a normalised profile and starts a session", async () => {
    const res = await app.request("/api/auth/signup", { method: "POST", json: account });

    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      email: "asha@example.com",
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: null,
      address_line: "12 MG Road",
    });
    expect(res.headers.get("set-cookie")).toMatch(/^twiggy_session=[^;]+;.*HttpOnly.*Secure.*SameSite=Lax/i);
  });

  it("refuses a second account with the same email in any letter case", async () => {
    const res = await app.request("/api/auth/signup", {
      method: "POST",
      json: { ...account, email: "ASHA@example.com" },
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "email_taken" } });
  });

  it("rejects a password longer than bcrypt can check", async () => {
    const res = await app.request("/api/auth/signup", {
      method: "POST",
      json: { ...account, email: "long@example.com", password: "x".repeat(73) },
    });
    expect(res.status).toBe(400);
  });

  it("logs in with the right password and answers the same for a wrong password or an unknown email", async () => {
    const ok = await app.request("/api/auth/login", {
      method: "POST",
      json: { email: account.email, password: account.password },
    });
    expect(ok.status).toBe(200);
    expect(sessionCookie(ok)).toMatch(/^twiggy_session=/);

    for (const credentials of [
      { email: account.email, password: "wrong password" },
      { email: "nobody@example.com", password: account.password },
    ]) {
      const res = await app.request("/api/auth/login", { method: "POST", json: credentials });
      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ error: { code: "invalid_credentials" } });
    }
  });

  it("revokes every token on logout", async () => {
    const login = await app.request("/api/auth/login", {
      method: "POST",
      json: { email: account.email, password: account.password },
    });
    const cookie = sessionCookie(login);

    expect((await app.request("/api/auth/session", { cookie })).status).toBe(200);
    expect((await app.request("/api/auth/logout", { method: "POST", cookie })).status).toBe(204);
    expect((await app.request("/api/auth/session", { cookie })).status).toBe(401);
  });

  it("rejects missing, malformed and forged tokens", async () => {
    const forged = await signToken(
      "a-different-secret-of-32-characters!",
      { id: "00000000-0000-4000-8000-000000000000", tokenVersion: 0 },
      60,
    );

    expect((await app.request("/api/users/me")).status).toBe(401);
    expect((await app.request("/api/users/me", { token: "not-a-jwt" })).status).toBe(401);
    expect((await app.request("/api/users/me", { token: forged })).status).toBe(401);
  });
});

describe("POST /api/eval/token", () => {
  it("creates a fresh user for every call and returns a bearer token for it", async () => {
    const profile = { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 };
    const res = await app.request("/api/eval/token", { method: "POST", json: profile });
    expect(res.status).toBe(200);
    const { token } = (await res.json()) as { token: string };
    const otherToken = await app.evalToken(profile);

    const me = (await (await app.request("/api/users/me", { token })).json()) as { id: string };
    const other = (await (await app.request("/api/users/me", { token: otherToken })).json()) as { id: string };
    expect(me).toMatchObject({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500, email: null });
    expect(other.id).not.toBe(me.id);
  });

  it("accepts all four diets, including eggetarian", async () => {
    for (const diet of ["veg", "jain", "eggetarian", "nonveg"]) {
      const token = await app.evalToken({ diet, allergens: [], city: "Pune" });
      expect(await (await app.request("/api/users/me", { token })).json()).toMatchObject({ diet });
    }
  });

  it("normalises common spellings of allergens and cities", async () => {
    const token = await app.evalToken({ diet: "nonveg", allergens: ["Peanuts", "milk", "prawns"], city: "bombay" });
    expect(await (await app.request("/api/users/me", { token })).json()).toMatchObject({
      allergens: ["peanut", "dairy", "shellfish"],
      city: "Mumbai",
      budget: null,
    });
  });

  it("rejects an unknown diet, allergen or city with a 400 that names the field", async () => {
    const base = { diet: "veg", allergens: [], city: "Delhi" };
    for (const [field, profile] of [
      ["diet", { ...base, diet: "carnivore" }],
      ["allergens.0", { ...base, allergens: ["sesame"] }],
      ["city", { ...base, city: "London" }],
    ] as const) {
      const res = await app.request("/api/eval/token", { method: "POST", json: profile });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: { code: "invalid_request", issues: [{ path: field }] } });
    }
  });
});
