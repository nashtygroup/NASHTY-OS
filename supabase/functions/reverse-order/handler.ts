import { authenticateRequest, type AuthVerifier } from '../_shared/auth.ts';
import { createCommandHandler, type CommandRpcClient } from '../_shared/command.ts';
import { AppError, jsonResponse, rpcAppError } from '../_shared/http.ts';
import { readJsonBody } from '../_shared/input.ts';
import { authenticateStaffSession, type StaffSessionStore } from '../_shared/staff.ts';
import { objectBody } from '../_shared/validation.ts';

type Options = { rpcName: string; payloadParameter: string; maxBytes?: number };

export function createReverseOrderHandler(
  deps: { auth: AuthVerifier; service: CommandRpcClient; sessions: StaffSessionStore },
  options: Options,
) {
  const staffSessionHandler = createCommandHandler(deps, options);
  return async (request: Request, context: { requestId: string; cors: Record<string, string> }): Promise<Response> => {
    if (request.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED', 'Only POST is allowed', 405);
    const idempotencyKey = request.headers.get('x-idempotency-key')?.trim() ?? '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)) {
      throw new AppError('IDEMPOTENCY_KEY_REQUIRED', 'x-idempotency-key must be a UUID', 422);
    }
    const payload = objectBody(await readJsonBody(request, options.maxBytes ?? 64 * 1024));
    if (payload.type !== 'void' || typeof payload.voidPin !== 'string') {
      return staffSessionHandler(new Request(request.url, {
        method: request.method,
        headers: request.headers,
        body: JSON.stringify(payload),
      }), context);
    }
    if (!/^\d{4,8}$/.test(payload.voidPin)) {
      throw new AppError('VALIDATION_ERROR', 'voidPin must contain 4 to 8 digits', 422);
    }
    const approvalId = payload.approvalId;
    if (approvalId !== undefined && approvalId !== null
        && (typeof approvalId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(approvalId))) {
      throw new AppError('VALIDATION_ERROR', 'approvalId must be a UUID', 422);
    }
    const user = await authenticateRequest(request, deps.auth);
    // The staff signed in on this terminal is recorded as the one who voids.
    const staff = await authenticateStaffSession(request, deps.sessions, user.id);
    const { data, error } = await deps.service.rpc('void_order_with_pin_command', {
      p_terminal_auth_user_id: user.id,
      p_action: { ...payload, actorSessionId: staff.id },
      p_idempotency_key: idempotencyKey,
    });
    if (error) throw rpcAppError(error);
    const result = data as Record<string, unknown> | null;
    if (result && result.ok === false) throw voidRefusal(result);
    return jsonResponse(data, { requestId: context.requestId });
  };
}

// A refused void keeps the cashier signed in, so none of these use 401 or 403.
export function voidRefusal(result: Record<string, unknown>): AppError {
  const code = String(result.code ?? 'VOID_REFUSED');
  const details: Record<string, unknown> = {};
  if (result.attemptsLeft !== undefined) details.attemptsLeft = result.attemptsLeft;
  if (result.lockedUntil !== undefined) details.lockedUntil = result.lockedUntil;
  if (code === 'VOID_PIN_LOCKED') return new AppError(code, 'PIN void terkunci 5 menit karena 5 kali salah.', 423, details);
  if (code === 'VOID_PIN_INVALID') {
    const left = Number(result.attemptsLeft);
    return new AppError(code, Number.isFinite(left) ? `PIN void salah. Sisa ${left} kali coba sebelum terkunci 5 menit.` : 'PIN void salah.', 422, details);
  }
  if (code === 'CLOSED_SHIFT_MANAGER_REQUIRED') {
    return new AppError(code, 'Order ini dari shift yang sudah ditutup. Void hanya bisa dengan persetujuan manager.', 409);
  }
  if (code === 'OPEN_SHIFT_REQUIRED') {
    return new AppError(code, 'Buka shift dulu. Uang tunai yang dikembalikan dicatat sebagai kas keluar shift berjalan.', 409);
  }
  return new AppError(code, 'Void ditolak.', 409);
}
