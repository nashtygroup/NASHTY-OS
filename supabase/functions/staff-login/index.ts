import { loadEdgeConfig } from '../_shared/env.ts';
import { withEdgeKernel } from '../_shared/kernel.ts';
import { createServiceClient, createUserClient } from '../_shared/supabase.ts';
import { createStaffLoginHandler, type RpcClient } from './handler.ts';

const config = loadEdgeConfig((name) => Deno.env.get(name));
const service = createServiceClient(config);
const handler = withEdgeKernel(async (request, context) => {
  const authorization = request.headers.get('authorization') ?? '';
  return createStaffLoginHandler({ auth: createUserClient(config, authorization).auth, service: service as unknown as RpcClient })(request, context);
}, config.allowedOrigins);

Deno.serve(handler);
