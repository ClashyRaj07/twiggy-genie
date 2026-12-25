import { CommerceApiError } from "../commerce-api.js";

// Runs one Commerce API call for a tool. A successful answer becomes structured content, with the same JSON as text
// for clients that read only text. A refusal becomes a tool error whose text starts with the API's error code, so
// the assistant can tell the user exactly why.
export async function respond<Result extends Record<string, unknown>>(call: () => Promise<Result>) {
  try {
    const result = await call();
    return { content: [{ type: "text" as const, text: JSON.stringify(result) }], structuredContent: result };
  } catch (error) {
    if (!(error instanceof CommerceApiError)) throw error;
    return { content: [{ type: "text" as const, text: `${error.code}: ${error.message}` }], isError: true as const };
  }
}
