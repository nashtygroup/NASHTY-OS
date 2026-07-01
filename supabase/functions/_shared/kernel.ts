import { getRequestId } from './auth.ts';
import { corsHeaders, handlePreflight } from './cors.ts';
import { errorResponse } from './http.ts';
import { logEvent } from './logger.ts';

type Handler = (request: Request, context: { requestId: string; cors: Record<string, string> }) => Promise<Response>;

export function withEdgeKernel(handler: Handler, allowedOrigins: ReadonlySet<string>): (request: Request) => Promise<Response> {
  return async (request) => {
    const requestId = getRequestId(request);
    try {
      if (request.method === 'OPTIONS') return handlePreflight(request, allowedOrigins);
      const cors = corsHeaders(request.headers.get('origin'), allowedOrigins);
      const response = await handler(request, { requestId, cors });
      const headers = new Headers(response.headers);
      for (const [key, value] of Object.entries(cors)) headers.set(key, value);
      headers.set('x-request-id', requestId);
      return new Response(response.body, { status: response.status, headers });
    } catch (error) {
      logEvent('error', 'edge_request_failed', { requestId, errorName: error instanceof Error ? error.name : 'Unknown' });
      let cors: Record<string, string> = {};
      try { cors = corsHeaders(request.headers.get('origin'), allowedOrigins); } catch { /* keep forbidden origins header-free */ }
      return errorResponse(error, { requestId, headers: cors });
    }
  };
}
