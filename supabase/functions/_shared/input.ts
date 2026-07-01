import { AppError } from './http.ts';

export async function readJsonBody(request: Request, maxBytes = 64 * 1024): Promise<unknown> {
  const contentType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') throw new AppError('CONTENT_TYPE_INVALID', 'Content-Type must be application/json', 415);
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(declared) && declared > maxBytes) throw new AppError('PAYLOAD_TOO_LARGE', 'Request body is too large', 413);
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) throw new AppError('PAYLOAD_TOO_LARGE', 'Request body is too large', 413);
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError('JSON_INVALID', 'Request body must contain valid JSON', 400);
  }
}
