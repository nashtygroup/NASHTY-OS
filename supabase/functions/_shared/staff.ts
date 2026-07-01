import { AppError } from './http.ts';
import { sha256Hex } from './tokens.ts';

export type StaffSessionRecord = {
  id: string;
  tenantId: string;
  outletId: string;
  terminalId: string;
  staffId: string;
  staffRole: 'owner' | 'manager' | 'cashier' | 'kitchen';
  terminalAuthUserId: string;
  expiresAt: string;
  lastSeenAt: string | null;
  idleTimeoutSeconds: number;
  revokedAt: string | null;
  staffStatus: string;
  terminalStatus: string;
};

export type StaffSessionStore = {
  findByTokenHash(tokenHash: string): Promise<StaffSessionRecord | null>;
  markSeen?(sessionId: string, seenAt: Date): Promise<void>;
};

export async function authenticateStaffSession(
  request: Request,
  store: StaffSessionStore,
  authUserId: string,
  now = new Date(),
): Promise<StaffSessionRecord> {
  const token = request.headers.get('x-staff-session')?.trim();
  if (!token || token.length < 32 || token.length > 512) {
    throw new AppError('STAFF_SESSION_REQUIRED', 'A valid staff session is required', 401);
  }
  const session = await store.findByTokenHash(await sha256Hex(token));
  const expiresAt = Date.parse(session?.expiresAt || '');
  const lastSeenAt = Date.parse(session?.lastSeenAt || session?.expiresAt || '');
  const idleTimeoutMs = Math.max(300, Math.min(session?.idleTimeoutSeconds || 3600, 3600)) * 1000;
  if (!session || session.revokedAt !== null || session.staffStatus !== 'active'
      || session.terminalStatus !== 'active' || session.terminalAuthUserId !== authUserId
      || expiresAt <= now.getTime() || lastSeenAt + idleTimeoutMs <= now.getTime()) {
    throw new AppError('STAFF_SESSION_INVALID', 'Staff session is invalid or expired', 401);
  }
  await store.markSeen?.(session.id, now);
  return session;
}
