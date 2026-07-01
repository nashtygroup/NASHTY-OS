export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;

  constructor(
    code: string,
    message: string,
    status = 400,
    details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

type ResponseOptions = {
  requestId: string;
  status?: number;
  headers?: HeadersInit;
};

export function jsonResponse(data: unknown, options: ResponseOptions): Response {
  return new Response(JSON.stringify({ data, requestId: options.requestId }), {
    status: options.status ?? 200,
    headers: { 'content-type': 'application/json; charset=utf-8', 'x-request-id': options.requestId, ...options.headers },
  });
}

export function errorResponse(error: unknown, options: ResponseOptions): Response {
  const safe = error instanceof AppError
    ? error
    : new AppError('INTERNAL_ERROR', 'Internal server error', 500);
  const body: Record<string, unknown> = {
    error: { code: safe.code, message: safe.message },
    requestId: options.requestId,
  };
  if (safe.details !== undefined && safe.status < 500) {
    (body.error as Record<string, unknown>).details = safe.details;
  }
  return new Response(JSON.stringify(body), {
    status: safe.status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'x-request-id': options.requestId, ...options.headers },
  });
}

export function rpcAppError(error: unknown): AppError {
  const message = typeof error === 'object' && error && 'message' in error ? String(error.message) : 'Command failed';
  const code = typeof error === 'object' && error && 'code' in error ? String(error.code) : 'COMMAND_FAILED';
  return new AppError(code, message, code === '28000' || code === '42501' ? 403 : 422);
}
