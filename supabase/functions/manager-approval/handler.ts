import { authenticateRequest, type AuthVerifier } from '../_shared/auth.ts';
import { AppError, jsonResponse, rpcAppError } from '../_shared/http.ts';
import { readJsonBody } from '../_shared/input.ts';
import { authenticateStaffSession, type StaffSessionStore } from '../_shared/staff.ts';
import { randomToken, sha256Hex } from '../_shared/tokens.ts';
import { clientIp, nonNegativeInteger, objectBody, pin, requiredString, uuid } from '../_shared/validation.ts';

const APPROVAL_PURPOSES = ['void', 'refund', 'discount', 'closed_shift_void'];

export type RpcClient = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }> };

export function createManagerApprovalHandler(deps: { auth: AuthVerifier; service: RpcClient; sessions: StaffSessionStore }) {
  return async (request: Request, context: { requestId: string; cors: Record<string, string> }): Promise<Response> => {
    if (request.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED', 'Only POST is allowed', 405);
    const user = await authenticateRequest(request, deps.auth);
    const requester = await authenticateStaffSession(request, deps.sessions, user.id);
    const body = objectBody(await readJsonBody(request, 4096));
    const purpose = requiredString(body, 'purpose', 4, 17);
    if (!APPROVAL_PURPOSES.includes(purpose)) throw new AppError('VALIDATION_ERROR', 'purpose must be void, refund, discount or closed_shift_void', 422);
    // A discount is approved before the order exists.
    const orderId = purpose === 'discount' && (body.orderId === undefined || body.orderId === null) ? null : uuid(body, 'orderId');
    const rawManagerToken = randomToken();
    const fingerprint = typeof body.clientFingerprint === 'string' && body.clientFingerprint.length <= 256
      ? await sha256Hex(body.clientFingerprint) : null;
    const { data, error } = await deps.service.rpc('manager_approval_command', {
      p_terminal_auth_user_id: user.id, p_requester_staff_session_id: requester.id,
      p_manager_staff_id: uuid(body, 'managerStaffId'), p_pin: pin(body),
      p_token_hash: await sha256Hex(rawManagerToken), p_order_id: orderId,
      p_purpose: purpose, p_max_amount: nonNegativeInteger(body, 'maxAmount'),
      p_reason: requiredString(body, 'reason', 3, 500).trim(),
      p_client_fingerprint_hash: fingerprint, p_ip_address: clientIp(request),
    });
    if (error) throw rpcAppError(error);
    const result = data as Record<string, unknown>;
    if (!result?.ok) {
      const locked = result?.code === 'STAFF_LOCKED';
      throw new AppError(String(result?.code ?? 'APPROVAL_FAILED'), locked ? 'Manager access is temporarily locked' : 'Manager credentials are invalid', locked ? 423 : 403,
        result?.lockedUntil ? { lockedUntil: result.lockedUntil } : undefined);
    }
    return jsonResponse(result, { requestId: context.requestId });
  };
}
