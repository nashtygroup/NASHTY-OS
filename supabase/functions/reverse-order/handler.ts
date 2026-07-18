import { authenticateRequest, type AuthVerifier } from '../_shared/auth.ts';
import { createCommandHandler, type CommandRpcClient } from '../_shared/command.ts';
import { AppError, jsonResponse, rpcAppError } from '../_shared/http.ts';
import { readJsonBody } from '../_shared/input.ts';
import { type StaffSessionStore } from '../_shared/staff.ts';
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
    const user = await authenticateRequest(request, deps.auth);
    const { data, error } = await deps.service.rpc('void_order_with_pin_command', {
      p_terminal_auth_user_id: user.id,
      p_action: payload,
      p_idempotency_key: idempotencyKey,
    });
    if (error) throw rpcAppError(error);
    return jsonResponse(data, { requestId: context.requestId });
  };
}
