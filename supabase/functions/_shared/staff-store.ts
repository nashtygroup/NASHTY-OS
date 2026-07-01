import type { StaffSessionRecord, StaffSessionStore } from './staff.ts';

type QueryResult = { data: Record<string, unknown> | null; error: unknown };
type FilterQuery = {
  eq(column: string, value: string): FilterQuery;
  maybeSingle(): PromiseLike<QueryResult>;
};
type UpdateQuery = { eq(column: string, value: string): PromiseLike<{ error: unknown }> };
type ServiceClient = {
  from(table: string): {
    select(columns: string): FilterQuery;
    update(values: Record<string, unknown>): UpdateQuery;
  };
};

async function one(client: ServiceClient, table: string, columns: string, filters: Record<string, string>) {
  let query = client.from(table).select(columns);
  for (const [column, value] of Object.entries(filters)) query = query.eq(column, value);
  const result = await query.maybeSingle();
  if (result.error) throw result.error;
  return result.data;
}

export function createStaffSessionStore(clientValue: unknown): StaffSessionStore {
  const client = clientValue as ServiceClient;
  return {
    async findByTokenHash(tokenHash: string): Promise<StaffSessionRecord | null> {
      const session = await one(client, 'staff_sessions', 'id,tenant_id,outlet_id,terminal_id,staff_id,expires_at,last_seen_at,revoked_at', { token_hash: tokenHash });
      if (!session) return null;
      const staff = await one(client, 'staff_profiles', 'role,status', { tenant_id: String(session.tenant_id), id: String(session.staff_id) });
      const terminal = await one(client, 'terminal_devices', 'auth_user_id,status', { tenant_id: String(session.tenant_id), id: String(session.terminal_id) });
      const config = await one(client, 'auth_security_config', 'staff_session_idle_seconds', { tenant_id: String(session.tenant_id) });
      if (!staff || !terminal) return null;
      return {
        id: String(session.id), tenantId: String(session.tenant_id), outletId: String(session.outlet_id),
        terminalId: String(session.terminal_id), staffId: String(session.staff_id),
        staffRole: staff.role as StaffSessionRecord['staffRole'], terminalAuthUserId: String(terminal.auth_user_id),
        expiresAt: String(session.expires_at), revokedAt: session.revoked_at === null ? null : String(session.revoked_at),
        lastSeenAt: session.last_seen_at === null ? null : String(session.last_seen_at),
        idleTimeoutSeconds: Number(config?.staff_session_idle_seconds) || 3600,
        staffStatus: String(staff.status), terminalStatus: String(terminal.status),
      };
    },
    async markSeen(sessionId: string, seenAt: Date): Promise<void> {
      const result = await client.from('staff_sessions').update({ last_seen_at: seenAt.toISOString() }).eq('id', sessionId);
      if (result.error) throw result.error;
    },
  };
}
