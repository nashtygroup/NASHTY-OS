import { authenticateRequest, type AuthVerifier } from '../_shared/auth.ts';
import { AppError, jsonResponse, rpcAppError } from '../_shared/http.ts';
import { readJsonBody } from '../_shared/input.ts';
import { randomToken, sha256Hex } from '../_shared/tokens.ts';
import { clientIp, objectBody, pin, uuid } from '../_shared/validation.ts';

export type RpcClient = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }> };

export function createStaffLoginHandler(deps: { auth: AuthVerifier; service: RpcClient }) {
  return async (request: Request, context: { requestId: string; cors: Record<string, string> }): Promise<Response> => {
    if (request.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED', 'Only POST is allowed', 405);
    const user = await authenticateRequest(request, deps.auth);
    const body = objectBody(await readJsonBody(request, 2048));
    const staffId = uuid(body, 'staffId');
    const staffPin = pin(body);
    const rawToken = randomToken();
    const fingerprint = typeof body.clientFingerprint === 'string' && body.clientFingerprint.length <= 256
      ? await sha256Hex(body.clientFingerprint) : null;
    const { data, error } = await deps.service.rpc('staff_login_command', {
      p_terminal_auth_user_id: user.id, p_staff_id: staffId, p_pin: staffPin,
      p_token_hash: await sha256Hex(rawToken), p_client_fingerprint_hash: fingerprint,
      p_ip_address: clientIp(request),
    });
    if (error) throw rpcAppError(error);
    const result = data as Record<string, unknown>;
    if (!result?.ok) {
      const locked = result?.code === 'STAFF_LOCKED';
      throw new AppError(String(result?.code ?? 'LOGIN_FAILED'), locked ? 'Staff access is temporarily locked' : 'Staff credentials are invalid', locked ? 423 : 401,
        result?.lockedUntil ? { lockedUntil: result.lockedUntil } : undefined);
    }
    return jsonResponse({ ...result, staffSessionToken: rawToken, ok: undefined }, { requestId: context.requestId });
  };
}
