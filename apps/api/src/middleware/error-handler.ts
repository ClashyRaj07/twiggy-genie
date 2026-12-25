import type { ErrorResponse } from "@twiggy/shared";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { AppError } from "../errors.js";

export const notFoundHandler: RequestHandler = (req, res) => {
  const body: ErrorResponse = { error: { code: "not_found", message: `No route for ${req.method} ${req.path}` } };
  res.status(404).json(body);
};

export const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  const [status, body] = toErrorResponse(err);
  if (status === 500) console.error(err);
  res.status(status).json(body);
};

function toErrorResponse(err: unknown): [number, ErrorResponse] {
  if (err instanceof AppError) {
    return [err.status, { error: { code: err.code, message: err.message } }];
  }
  if (err instanceof ZodError) {
    const issues = err.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
    return [
      400,
      { error: { code: "invalid_request", message: "The request did not match the expected format.", issues } },
    ];
  }
  if (isClientError(err)) {
    return [err.status, { error: { code: "invalid_request", message: err.message } }];
  }
  return [500, { error: { code: "internal_error", message: "Something went wrong on our side." } }];
}

// Express's body parser marks malformed or oversized bodies with a 4xx status.
function isClientError(err: unknown): err is Error & { status: number } {
  return (
    err instanceof Error && "status" in err && typeof err.status === "number" && err.status >= 400 && err.status < 500
  );
}
