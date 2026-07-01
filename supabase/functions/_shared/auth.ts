import { AppError } from './http.ts';

export type AuthUser = { id: string };
export type AuthVerifier = {
  getUser(token: string): Promise<{ data: { user: AuthUser | null }; error: unknown }>;
};

export async function authenticateRequest(request: Request, auth: AuthVerifier): Promise<AuthUser> {
  const authorization = request.headers.get('authorization') ?? '';
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match?.[1]) throw new AppError('AUTH_REQUIRED', 'Authorization bearer token is required', 401);
  const { data, error } = await auth.getUser(match[1]);
  if (error || !data.user) throw new AppError('AUTH_INVALID', 'Authentication token is invalid', 401);
  return data.user;
}

export function getRequestId(request: Request): string {
  const supplied = request.headers.get('x-request-id');
  return supplied && /^[A-Za-z0-9._-]{1,64}$/.test(supplied) ? supplied : crypto.randomUUID();
}
