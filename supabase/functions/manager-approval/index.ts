import { loadEdgeConfig } from '../_shared/env.ts';
import { withEdgeKernel } from '../_shared/kernel.ts';
import { createStaffSessionStore } from '../_shared/staff-store.ts';
import { createServiceClient, createUserClient } from '../_shared/supabase.ts';
import { createManagerApprovalHandler, type RpcClient } from './handler.ts';

const config = loadEdgeConfig((name) => Deno.env.get(name));
const service = createServiceClient(config);
const sessions = createStaffSessionStore(service);
const handler = withEdgeKernel(async (request, context) => {
  const authorization = request.headers.get('authorization') ?? '';
  return createManagerApprovalHandler({ auth: createUserClient(config, authorization).auth, service: service as unknown as RpcClient, sessions })(request, context);
}, config.allowedOrigins);

Deno.serve(handler);
