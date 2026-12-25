import type { ErrorCode } from "@twiggy/shared";

// An expected failure: the HTTP status and machine-readable code the client receives, with a message it can show.
export class AppError extends Error {
  readonly status: number;
  readonly code: ErrorCode;

  constructor(status: number, code: ErrorCode, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
