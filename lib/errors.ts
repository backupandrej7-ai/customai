export class AppError extends Error {
  public readonly statusCode: number;
  public readonly details?: unknown;

  constructor(message: string, statusCode = 500, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.details = details;
  }
}

export class NotImplementedAppError extends AppError {
  constructor(message = "This endpoint is scaffolded for Phase 2 implementation.") {
    super(message, 501);
    this.name = "NotImplementedAppError";
  }
}
