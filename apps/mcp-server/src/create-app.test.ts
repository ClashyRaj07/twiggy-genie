import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { Cart, Menu, Order, OrderList, OrderPreview, SearchResult } from "@twiggy/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// The contract tests drive the real Commerce API, on an in-memory Postgres with the full catalogue, through this server.
import { startTestApp, type TestApp } from "../../api/src/test-app.js";
import { createApp } from "./create-app.js";

const TOOLS = [
  "add_to_cart",
  "cancel_order",
  "get_menu",
  "place_order",
  "preview_order",
  "search_restaurants",
  "track_order",
  "view_cart",
];

let api: TestApp;
let server: Server;
let baseUrl: string;
const clients: Client[] = [];

beforeAll(async () => {
  api = await startTestApp();
  server = createApp({ apiUrl: api.baseUrl }).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await Promise.all(clients.map((client) => client.close()));
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  await api.close();
});

async function connect(token: string): Promise<Client> {
  const client = new Client({ name: "twiggy-test", version: "1.0.0" }, { versionNegotiation: { mode: "auto" } });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    }),
  );
  clients.push(client);
  return client;
}

// A tool's structured result; the test fails if the tool reported an error.
async function call<T>(client: Client, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const result = await client.callTool({ name, arguments: args });
  expect(result.isError, JSON.stringify(result.content)).toBeFalsy();
  return result.structuredContent as T;
}

// The text of a tool error; the test fails if the tool succeeded.
async function callError(client: Client, name: string, args: Record<string, unknown> = {}): Promise<string> {
  const result = await client.callTool({ name, arguments: args });
  expect(result.isError).toBe(true);
  const [first] = result.content;
  return first?.type === "text" ? first.text : "";
}

const postInitialize = (headers: Record<string, string> = {}) =>
  fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "legacy-client", version: "1.0.0" },
      },
    }),
  });

describe("MCP server", () => {
  it("reports its health", async () => {
    const res = await fetch(`${baseUrl}/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", service: "mcp-server" });
  });

  it("refuses requests without a valid bearer token", async () => {
    const missing = await postInitialize();
    expect(missing.status).toBe(401);
    expect(missing.headers.get("www-authenticate")).toContain("Bearer");

    const invalid = await postInitialize({ authorization: "Bearer not-a-real-token" });
    expect(invalid.status).toBe(401);
    expect(invalid.headers.get("www-authenticate")).toContain('error="invalid_token"');

    await expect(connect("not-a-real-token")).rejects.toThrow();
  });

  it("serves the current protocol to the official client", async () => {
    const client = await connect(await api.evalToken({ diet: "veg", allergens: [], city: "Pune" }));
    expect(client.getNegotiatedProtocolVersion()).toBe("2026-07-28");
    expect(client.getServerVersion()?.name).toBe("twiggy");
    expect(client.getInstructions()).toContain("explicit yes");
  });

  it("still serves a 2025-era client that starts with initialize", async () => {
    const token = await api.evalToken({ diet: "veg", allergens: [], city: "Pune" });
    const res = await postInitialize({ authorization: `Bearer ${token}` });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const data = (await res.text()).split("\n").find((line) => line.startsWith("data: "));
    expect(JSON.parse(data?.slice("data: ".length) ?? "null")).toMatchObject({
      id: 1,
      result: { protocolVersion: "2025-06-18", serverInfo: { name: "twiggy" } },
    });
  });

  it("lists exactly the eight tools, each with typed input and output schemas", async () => {
    const client = await connect(await api.evalToken({ diet: "veg", allergens: [], city: "Pune" }));
    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name).sort()).toEqual(TOOLS);
    for (const tool of tools) {
      expect(tool.description, tool.name).toBeTruthy();
      expect(tool.inputSchema.type, tool.name).toBe("object");
      expect(tool.outputSchema?.type, tool.name).toBe("object");
    }
    // JSON Schema patterns carry no regex flags, so the published id pattern must accept dataset ids as written.
    const addToCart = tools.find((tool) => tool.name === "add_to_cart");
    const dishId = addToCart?.inputSchema.properties?.dish_id as { pattern: string };
    expect(new RegExp(dishId.pattern).test("D0001")).toBe(true);
  });
});

describe("ordering through the tools", () => {
  it("searches, adds to the cart, previews, places, tracks and cancels", async () => {
    const client = await connect(
      await api.evalToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }),
    );

    const found = await call<SearchResult>(client, "search_restaurants", { max_price: 300, max_eta_minutes: 45 });
    for (const dish of found.restaurants.flatMap((restaurant) => restaurant.dishes)) {
      expect(dish).toMatchObject({ veg_type: "veg" });
      expect(dish.allergens).not.toContain("peanut");
      expect(dish.price).toBeLessThanOrEqual(300);
      expect(dish.eta_minutes).toBeLessThanOrEqual(45);
    }
    const restaurant = found.restaurants[0];
    const dish = restaurant?.dishes[0];
    if (!restaurant || !dish) throw new Error("The search found nothing to order");

    const menu = await call<Menu>(client, "get_menu", { restaurant_id: restaurant.id.toLowerCase() });
    expect(menu.dishes.find((item) => item.id === dish.id)?.allowed).toBe(true);

    const cart = await call<Cart>(client, "add_to_cart", { dish_id: dish.id.toLowerCase(), quantity: 1 });
    expect(cart.items).toEqual([expect.objectContaining({ dish_id: dish.id, quantity: 1 })]);
    expect((await call<Cart>(client, "view_cart")).total).toBe(dish.price);

    const preview = await call<OrderPreview>(client, "preview_order");
    expect(preview).toMatchObject({ total: dish.price, needs_reconfirmation: false });
    const order = await call<Order>(client, "place_order", { confirmation_id: preview.confirmation_id });
    expect(order).toMatchObject({ status: "PLACED", total: dish.price, delivery_address: "Bengaluru city centre" });

    const tracked = await call<OrderList>(client, "track_order", { order_id: order.id });
    expect(tracked.orders).toEqual([expect.objectContaining({ id: order.id, status: "PLACED" })]);
    const recent = await call<OrderList>(client, "track_order");
    expect(recent.orders.map((item) => item.id)).toEqual([order.id]);

    expect((await call<Order>(client, "cancel_order", { order_id: order.id })).status).toBe("CANCELLED");
  });

  it("never places an order without a confirmation id from a preview", async () => {
    const client = await connect(await api.evalToken({ diet: "nonveg", allergens: [], city: "Bengaluru" }));
    const { dish } = await api.findDish((e) => e.restaurant.city === "Bengaluru" && e.restaurant.isOpen);
    await call<Cart>(client, "add_to_cart", { dish_id: dish.id, quantity: 1 });

    expect(await callError(client, "place_order", {})).not.toBe("");
    expect(await callError(client, "place_order", { confirmation_id: "cnf_AAAAAAAAAAAAAAAAAAAAAA" })).toMatch(
      /^confirmation_not_found:/,
    );
    expect((await call<OrderList>(client, "track_order")).orders).toEqual([]);
  });

  it("keeps one user's confirmation id away from another", async () => {
    const owner = await connect(await api.evalToken({ diet: "nonveg", allergens: [], city: "Bengaluru" }));
    const intruder = await connect(await api.evalToken({ diet: "nonveg", allergens: [], city: "Bengaluru" }));
    const { dish } = await api.findDish((e) => e.restaurant.city === "Bengaluru" && e.restaurant.isOpen);
    await call<Cart>(owner, "add_to_cart", { dish_id: dish.id, quantity: 1 });
    const { confirmation_id } = await call<OrderPreview>(owner, "preview_order");

    expect(await callError(intruder, "place_order", { confirmation_id })).toMatch(/^confirmation_not_found:/);
  });

  it("refuses a dish with the user's allergen", async () => {
    const client = await connect(await api.evalToken({ diet: "nonveg", allergens: ["peanut"], city: "Bengaluru" }));
    const { dish } = await api.findDish(
      (e) => e.restaurant.city === "Bengaluru" && e.restaurant.isOpen && e.dish.allergens.includes("peanut"),
    );

    expect(await callError(client, "add_to_cart", { dish_id: dish.id, quantity: 1 })).toMatch(/^dish_not_allowed:/);
    expect((await call<Cart>(client, "view_cart")).items).toEqual([]);
  });

  it("asks again above ₹2,000 before placing", async () => {
    const client = await connect(await api.evalToken({ diet: "nonveg", allergens: [], city: "Bengaluru" }));
    const { dish } = await api.findDish(
      (e) => e.restaurant.city === "Bengaluru" && e.restaurant.isOpen && e.dish.priceRupees >= 250,
    );
    await call<Cart>(client, "add_to_cart", { dish_id: dish.id, quantity: 10 });

    const preview = await call<OrderPreview>(client, "preview_order");
    expect(preview.needs_reconfirmation).toBe(true);
    const { confirmation_id } = preview;
    expect(await callError(client, "place_order", { confirmation_id })).toMatch(/^reconfirmation_required:/);
    expect((await call<Order>(client, "place_order", { confirmation_id, reconfirmed: true })).status).toBe("PLACED");
  });

  it("rejects arguments outside the tool's schema", async () => {
    const client = await connect(await api.evalToken({ diet: "nonveg", allergens: [], city: "Bengaluru" }));

    expect(await callError(client, "add_to_cart", { dish_id: "D0001", quantity: 50 })).not.toBe("");
    expect(await callError(client, "get_menu", { restaurant_id: "pizza-place" })).not.toBe("");
  });
});
