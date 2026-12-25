import { z } from "zod";

// A refusal or failure from the Commerce API, carried to the MCP client as the tool's error.
export class CommerceApiError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const errorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    issues: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  }),
});

type Method = "GET" | "POST" | "PUT";

// Calls the Commerce API on behalf of one MCP caller, with that caller's own bearer token. The MCP server holds no
// rules and no data: every check happens in the API, so it applies to every client alike.
export function commerceApi(apiUrl: string, token: string) {
  return async <Schema extends z.ZodType>(
    schema: Schema,
    method: Method,
    path: string,
    body?: unknown,
  ): Promise<z.output<Schema>> => {
    let res: Response;
    let json: unknown;
    try {
      res = await fetch(`${apiUrl}/api${path}`, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      json = await res.json();
    } catch {
      throw new CommerceApiError("commerce_api_unavailable", "Twiggy is not reachable right now. Try again shortly.");
    }

    if (!res.ok) {
      const failure = errorBodySchema.safeParse(json);
      if (!failure.success) {
        throw new CommerceApiError("commerce_api_error", `Twiggy answered with HTTP ${res.status}.`);
      }
      const { code, message, issues = [] } = failure.data.error;
      const details = issues.map((issue) => `${issue.path || "request"}: ${issue.message}`).join("; ");
      throw new CommerceApiError(code, details ? `${message} ${details}` : message);
    }
    return schema.parse(json);
  };
}

export type CommerceApi = ReturnType<typeof commerceApi>;
