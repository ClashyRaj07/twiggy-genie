import type { McpServer } from "@modelcontextprotocol/server";
import { menuSchema, restaurantIdSchema, restaurantSearchSchema, searchResultSchema } from "@twiggy/shared";
import { z } from "zod";
import type { CommerceApi } from "../../commerce-api.js";
import { respond } from "../tool-result.js";

export function registerCatalogTools(server: McpServer, api: CommerceApi): void {
  server.registerTool(
    "search_restaurants",
    {
      description:
        "Search restaurants in the user's city. Returns open restaurants, each with its best matching dishes and a " +
        "delivery ETA in minutes (prep time plus travel). Every dish returned suits the user's diet and allergens. " +
        "Use only the filters the user asked for; with no filters it shows what is on offer. If nothing matches, " +
        "relax the least important filter and keep any dish or cuisine the user named.",
      inputSchema: restaurantSearchSchema,
      outputSchema: searchResultSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (search) => respond(() => api(searchResultSchema, "GET", `/restaurants?${queryString(search)}`)),
  );

  server.registerTool(
    "get_menu",
    {
      description:
        "Full menu of one restaurant. Each dish is marked allowed or blocked for this user, with the reason. Never " +
        "offer a blocked dish.",
      inputSchema: z.object({ restaurant_id: restaurantIdSchema.describe("Restaurant id, for example R001") }),
      outputSchema: menuSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ restaurant_id }) => respond(() => api(menuSchema, "GET", `/restaurants/${restaurant_id}/menu`)),
  );
}

function queryString(search: Record<string, string | number | boolean | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (value !== undefined) params.set(key, String(value));
  }
  return params.toString();
}
