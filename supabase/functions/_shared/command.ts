import { authenticateRequest, type AuthVerifier } from './auth.ts';
import { AppError, jsonResponse, rpcAppError } from './http.ts';
import { readJsonBody } from './input.ts';
import { authenticateStaffSession, type StaffSessionStore } from './staff.ts';
import { objectBody } from './validation.ts';

export type CommandRpcClient = {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
};

type CommandOptions = { rpcName: string; payloadParameter: string; maxBytes?: number };

export function createCommandHandler(
  deps: { auth: AuthVerifier; service: CommandRpcClient; sessions: StaffSessionStore },
  options: CommandOptions,
) {
  return async (request: Request, context: { requestId: string; cors: Record<string, string> }): Promise<Response> => {
    if (request.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED', 'Only POST is allowed', 405);
    const user = await authenticateRequest(request, deps.auth);
    const staff = await authenticateStaffSession(request, deps.sessions, user.id);
    const idempotencyKey = request.headers.get('x-idempotency-key')?.trim() ?? '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)) {
      throw new AppError('IDEMPOTENCY_KEY_REQUIRED', 'x-idempotency-key must be a UUID', 422);
    }
    const payload = objectBody(await readJsonBody(request, options.maxBytes ?? 64 * 1024));
    const rpcArgs: Record<string, unknown> = {
      p_context: { tenantId: staff.tenantId, outletId: staff.outletId, terminalId: staff.terminalId, staffSessionId: staff.id },
      p_idempotency_key: idempotencyKey,
      [options.payloadParameter]: payload,
    };
    const { data, error } = await deps.service.rpc(options.rpcName, rpcArgs);
    if (error) throw rpcAppError(error);
    return jsonResponse(data, { requestId: context.requestId });
  };
}
