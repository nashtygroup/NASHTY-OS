import { createCommandHandler, type CommandRpcClient } from './command.ts';
import { loadEdgeConfig } from './env.ts';
import { withEdgeKernel } from './kernel.ts';
import { createStaffSessionStore } from './staff-store.ts';
import { createServiceClient, createUserClient } from './supabase.ts';

export function wireCommand(rpcName: string, payloadParameter: string, maxBytes?: number) {
  const config = loadEdgeConfig((name) => Deno.env.get(name));
  const service = createServiceClient(config);
  const sessions = createStaffSessionStore(service);
  return withEdgeKernel(async (request, context) => {
    const authorization = request.headers.get('authorization') ?? '';
    return createCommandHandler({
      auth: createUserClient(config, authorization).auth,
      service: service as unknown as CommandRpcClient,
      sessions,
    }, { rpcName, payloadParameter, maxBytes })(request, context);
  }, config.allowedOrigins);
}
