import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestMcp, type TestMcp } from "./testing/test-mcp.js";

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

let mcp: TestMcp;

beforeAll(async () => {
  mcp = await startTestMcp();
});

afterAll(() => mcp.close());

const postInitialize = (headers: Record<string, string> = {}) =>
  fetch(`${mcp.baseUrl}/mcp`, {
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

const anyUser = () => mcp.api.evalToken({ diet: "veg", allergens: [], city: "Pune" });

describe("MCP server", () => {
  it("reports its health", async () => {
    const res = await fetch(`${mcp.baseUrl}/health`);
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

    await expect(mcp.connect("not-a-real-token")).rejects.toThrow();
  });

  it("serves the current protocol to the official client, with the ordering instructions", async () => {
    const client = await mcp.connect(await anyUser());
    expect(client.getNegotiatedProtocolVersion()).toBe("2026-07-28");
    expect(client.getServerVersion()?.name).toBe("twiggy");
    expect(client.getInstructions()).toContain("explicit yes");
  });

  it("still serves a 2025-era client that starts with initialize", async () => {
    const res = await postInitialize({ authorization: `Bearer ${await anyUser()}` });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const data = (await res.text()).split("\n").find((line) => line.startsWith("data: "));
    expect(JSON.parse(data?.slice("data: ".length) ?? "null")).toMatchObject({
      id: 1,
      result: { protocolVersion: "2025-06-18", serverInfo: { name: "twiggy" } },
    });
  });

  it("lists exactly the eight tools, each with typed input and output schemas", async () => {
    const client = await mcp.connect(await anyUser());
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
