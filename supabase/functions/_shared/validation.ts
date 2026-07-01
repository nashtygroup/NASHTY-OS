import { AppError } from './http.ts';

export function objectBody(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppError('VALIDATION_ERROR', 'JSON body must be an object', 422);
  return value as Record<string, unknown>;
}

export function requiredString(body: Record<string, unknown>, key: string, min: number, max: number): string {
  const value = body[key];
  if (typeof value !== 'string' || value.length < min || value.length > max) {
    throw new AppError('VALIDATION_ERROR', `${key} is invalid`, 422);
  }
  return value;
}

export function uuid(body: Record<string, unknown>, key: string): string {
  const value = requiredString(body, key, 36, 36);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new AppError('VALIDATION_ERROR', `${key} must be a UUID`, 422);
  }
  return value;
}

export function pin(body: Record<string, unknown>): string {
  const value = requiredString(body, 'pin', 4, 8);
  if (!/^\d{4,8}$/.test(value)) throw new AppError('VALIDATION_ERROR', 'pin must contain 4 to 8 digits', 422);
  return value;
}

export function nonNegativeInteger(body: Record<string, unknown>, key: string): number {
  const value = body[key];
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw new AppError('VALIDATION_ERROR', `${key} must be a non-negative integer`, 422);
  return value as number;
}

export function clientIp(request: Request): string | null {
  const value = request.headers.get('cf-connecting-ip')?.trim() ?? '';
  return /^[0-9a-f:.]{2,45}$/i.test(value) ? value : null;
}
