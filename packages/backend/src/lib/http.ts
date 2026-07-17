import { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

export class HttpError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
  }
}

export function jsonResponse(statusCode: number, body: unknown): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

export function getUserId(event: APIGatewayProxyEventV2WithJWTAuthorizer): string {
  const sub = event.requestContext.authorizer?.jwt?.claims?.sub;
  if (typeof sub !== 'string' || sub.length === 0) {
    throw new HttpError(401, 'Missing or invalid authenticated user');
  }
  return sub;
}

export function parseBody<T>(event: APIGatewayProxyEventV2WithJWTAuthorizer): T {
  if (!event.body) {
    throw new HttpError(400, 'Request body is required');
  }
  try {
    return JSON.parse(event.body) as T;
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON');
  }
}

export async function handleRoute(
  fn: () => Promise<APIGatewayProxyStructuredResultV2>,
): Promise<APIGatewayProxyStructuredResultV2> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse(err.statusCode, { message: err.message });
    }
    console.error('Unhandled handler error', err);
    return jsonResponse(500, { message: 'Internal server error' });
  }
}
