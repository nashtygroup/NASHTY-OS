const SECRET_KEY = /(authorization|cookie|password|token|secret|api[-_]?key|service[-_]?role|pin)/i;

export function redactLogData(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[TRUNCATED]';
  if (Array.isArray(value)) return value.slice(0, 100).map((item) => redactLogData(item, depth + 1));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).slice(0, 100).map(([key, item]) => [
      key, SECRET_KEY.test(key) ? '[REDACTED]' : redactLogData(item, depth + 1),
    ]));
  }
  return typeof value === 'string' && value.length > 1000 ? `${value.slice(0, 1000)}…` : value;
}

export function logEvent(level: 'info' | 'warn' | 'error', event: string, data: Record<string, unknown> = {}): void {
  const entry = JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...redactLogData(data) as object });
  (level === 'error' ? console.error : level === 'warn' ? console.warn : console.log)(entry);
}
