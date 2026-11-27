export class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function assertFound<T>(value: T | null | undefined, message: string): T {
  if (value == null) throw new ApiError(404, "NOT_FOUND", message);
  return value;
}
