import { loadEdgeConfig } from '../_shared/env.ts';
import { withEdgeKernel } from '../_shared/kernel.ts';
import { createStaffSessionStore } from '../_shared/staff-store.ts';
import { createServiceClient, createUserClient } from '../_shared/supabase.ts';
import { createModuleDataHandler, type RpcClient } from './handler.ts';

const config = loadEdgeConfig((name) => Deno.env.get(name));
const service = createServiceClient(config);
const sessions = createStaffSessionStore(service);

Deno.serve(withEdgeKernel(async (request, context) => createModuleDataHandler({
  auth: createUserClient(config, request.headers.get('authorization') ?? '').auth,
  service: service as unknown as RpcClient,
  sessions,
})(request, context), config.allowedOrigins));
