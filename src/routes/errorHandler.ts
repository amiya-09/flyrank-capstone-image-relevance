// The one place that turns an error into a response. Every error body has the same shape:
//   { "error": { "code": "NOT_FOUND", "message": "...", "details": ... } }
import type { ErrorRequestHandler, RequestHandler } from "express";
import { HttpError } from "../lib/httpError.js";
import type { Logger } from "../lib/logger.js";

export const notFoundHandler: RequestHandler = (req) => {
  throw new HttpError(404, "NOT_FOUND", `No route for ${req.method} ${req.path}`);
};

export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  // Express recognises an error handler by its four parameters, so `_next` has to stay.
  return (error: unknown, req, res, _next) => {
    const known = toHttpError(error);
    if (!known) {
      logger.error({ err: error, method: req.method, path: req.path }, "Unexpected error");
    }

    const { status, code, message, details } =
      known ?? new HttpError(500, "INTERNAL_ERROR", "Something went wrong on our side");

    res.status(status).json({
      error: { code, message, ...(details === undefined ? {} : { details }) },
    });
  };
}

/** Errors the caller caused. Anything else is our fault, and becomes a 500. */
function toHttpError(error: unknown): HttpError | undefined {
  if (error instanceof HttpError) return error;
  if (typeof error !== "object" || error === null) return undefined;

  // Express and its JSON parser mark their own errors with a `type` and a 4xx `status`.
  const { type, status } = error as { type?: unknown; status?: unknown };
  if (type === "entity.parse.failed") {
    return new HttpError(400, "INVALID_JSON", "The request body is not valid JSON");
  }
  if (type === "entity.too.large") {
    return new HttpError(413, "BODY_TOO_LARGE", "The request body is too large");
  }
  if (typeof status === "number" && status >= 400 && status < 500) {
    return new HttpError(status, "BAD_REQUEST", "The request could not be understood");
  }
  return undefined;
}
