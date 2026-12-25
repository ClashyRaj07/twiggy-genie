import type { AddressInfo } from "node:net";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { startTestApp } from "@twiggy/api/testing";
import { expect } from "vitest";
import { createApp } from "../create-app.js";

// This MCP server on a random local port, in front of the real Commerce API on an in-memory Postgres holding the
// full catalogue: the same path the hidden tests take.
export async function startTestMcp() {
  const api = await startTestApp();
  const server = createApp({ apiUrl: api.baseUrl }).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const clients: Client[] = [];

  // The official MCP client, connected with the given bearer token.
  const connect = async (token: string): Promise<Client> => {
    const client = new Client({ name: "twiggy-test", version: "1.0.0" }, { versionNegotiation: { mode: "auto" } });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
        requestInit: { headers: { authorization: `Bearer ${token}` } },
      }),
    );
    clients.push(client);
    return client;
  };

  const close = async () => {
    await Promise.all(clients.map((client) => client.close()));
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await api.close();
  };

  return { api, baseUrl, connect, close };
}

export type TestMcp = Awaited<ReturnType<typeof startTestMcp>>;

// A tool's structured result; the test fails if the tool reported an error.
export async function callTool<T>(client: Client, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const result = await client.callTool({ name, arguments: args });
  expect(result.isError, JSON.stringify(result.content)).toBeFalsy();
  return result.structuredContent as T;
}

// The text of a tool error; the test fails if the tool succeeded.
export async function callToolError(client: Client, name: string, args: Record<string, unknown> = {}): Promise<string> {
  const result = await client.callTool({ name, arguments: args });
  expect(result.isError).toBe(true);
  const [first] = result.content;
  return first?.type === "text" ? first.text : "";
}
