import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { AppError } from "../errors.js";

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({ error: { code: "not_found", message: `No route for ${req.method} ${req.path}` } });
};

export const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "invalid_request",
        message: "The request did not match the expected format.",
        issues: err.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
      },
    });
    return;
  }
  if (isClientError(err)) {
    res.status(err.status).json({ error: { code: "invalid_request", message: err.message } });
    return;
  }
  console.error(err);
  res.status(500).json({ error: { code: "internal_error", message: "Something went wrong on our side." } });
};

// Express's body parser marks malformed or oversized bodies with a 4xx status.
function isClientError(err: unknown): err is Error & { status: number } {
  return (
    err instanceof Error && "status" in err && typeof err.status === "number" && err.status >= 400 && err.status < 500
  );
}
