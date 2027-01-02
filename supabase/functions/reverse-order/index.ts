import { loadEdgeConfig } from '../_shared/env.ts';
import { withEdgeKernel } from '../_shared/kernel.ts';
import { createStaffSessionStore } from '../_shared/staff-store.ts';
import { createServiceClient, createUserClient } from '../_shared/supabase.ts';
import { createReverseOrderHandler } from './handler.ts';

const config = loadEdgeConfig((name) => Deno.env.get(name));
const service = createServiceClient(config);
const sessions = createStaffSessionStore(service);

Deno.serve(withEdgeKernel(async (request, context) => {
  const authorization = request.headers.get('authorization') ?? '';
  return createReverseOrderHandler({
    auth: createUserClient(config, authorization).auth,
    service,
    sessions,
  }, { rpcName: 'reverse_order_command', payloadParameter: 'p_action', maxBytes: 128 * 1024 })(request, context);
}, config.allowedOrigins));
