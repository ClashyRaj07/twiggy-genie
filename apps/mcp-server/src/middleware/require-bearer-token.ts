import type { AuthInfo } from "@modelcontextprotocol/server";
import { type ErrorResponse, sessionResponseSchema } from "@twiggy/shared";
import type { Response as ExpressResponse, RequestHandler } from "express";

declare global {
  namespace Express {
    interface Request {
      // Read by the MCP SDK's Node adapter and handed to the server factory as authInfo.
      auth?: AuthInfo;
    }
  }
}

// Every MCP request must carry a Twiggy bearer token. The Commerce API is the only judge of whether it is valid, so
// this server never holds the signing secret.
export function requireBearerToken(apiUrl: string): RequestHandler {
  return async (req, res, next) => {
    const token = req.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!token) {
      unauthorized(res, "Send a Twiggy bearer token. POST /api/eval/token returns one for testing.");
      return;
    }

    let session: Response;
    try {
      session = await fetch(`${apiUrl}/api/auth/session`, { headers: { authorization: `Bearer ${token}` } });
    } catch {
      unavailable(res);
      return;
    }
    if (session.status === 401) {
      unauthorized(res, "The token is invalid, expired or revoked.", "invalid_token");
      return;
    }
    if (!session.ok) {
      unavailable(res);
      return;
    }

    const { user_id } = sessionResponseSchema.parse(await session.json());
    req.auth = { token, clientId: user_id, scopes: [] };
    next();
  };
}

function unauthorized(res: ExpressResponse, message: string, error?: "invalid_token") {
  const body: ErrorResponse = { error: { code: "unauthorized", message } };
  res
    .status(401)
    .set("WWW-Authenticate", error ? `Bearer realm="twiggy", error="${error}"` : 'Bearer realm="twiggy"')
    .json(body);
}

function unavailable(res: ExpressResponse) {
  const body: ErrorResponse = {
    error: { code: "commerce_api_unavailable", message: "Twiggy is not reachable right now." },
  };
  res.status(502).json(body);
}
