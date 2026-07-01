import { AppError } from './http.ts';

const ALLOW_HEADERS = 'authorization, apikey, content-type, x-client-info, x-idempotency-key, x-request-id, x-staff-session';
const ALLOW_METHODS = 'POST, OPTIONS';

export function corsHeaders(origin: string | null, allowedOrigins: ReadonlySet<string>): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': ALLOW_HEADERS,
    'Access-Control-Allow-Methods': ALLOW_METHODS,
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (origin === null) return headers;
  if (!allowedOrigins.has(origin)) throw new AppError('ORIGIN_FORBIDDEN', 'Origin is not allowed', 403);
  headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

export function handlePreflight(request: Request, allowedOrigins: ReadonlySet<string>): Response {
  return new Response(null, { status: 204, headers: corsHeaders(request.headers.get('origin'), allowedOrigins) });
}
