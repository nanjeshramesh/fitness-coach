import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda';
import { handler } from './userHandler';

const ddbMock = mockClient(DynamoDBDocumentClient);

function makeEvent(
  routeKey: string,
  overrides: Partial<APIGatewayProxyEventV2WithJWTAuthorizer> = {},
): APIGatewayProxyEventV2WithJWTAuthorizer {
  return {
    version: '2.0',
    routeKey,
    rawPath: '/v1/me',
    rawQueryString: '',
    headers: {},
    requestContext: {
      authorizer: { jwt: { claims: { sub: 'user-123', email: 'test@example.com' }, scopes: [] } },
    } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer['requestContext'],
    isBase64Encoded: false,
    ...overrides,
  } as APIGatewayProxyEventV2WithJWTAuthorizer;
}

beforeEach(() => {
  ddbMock.reset();
  process.env.USERS_TABLE_NAME = 'fc-users';
});

describe('userHandler', () => {
  it('creates and returns a new profile on first GET /v1/me', async () => {
    ddbMock.on(GetCommand).resolves({ Item: undefined });
    ddbMock.on(PutCommand).resolves({});

    const result = await handler(makeEvent('GET /v1/me'));

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body ?? '{}');
    expect(body.userId).toBe('user-123');
    expect(body.email).toBe('test@example.com');
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(1);
  });

  it('returns the existing profile without writing on GET /v1/me', async () => {
    ddbMock.on(GetCommand).resolves({
      Item: { userId: 'user-123', email: 'test@example.com', createdAt: '2026-01-01T00:00:00.000Z' },
    });

    const result = await handler(makeEvent('GET /v1/me'));

    expect(result.statusCode).toBe(200);
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
  });

  it('updates the goal on PUT /v1/me/goal', async () => {
    ddbMock.on(GetCommand).resolves({
      Item: { userId: 'user-123', email: 'test@example.com', createdAt: '2026-01-01T00:00:00.000Z' },
    });
    ddbMock.on(PutCommand).resolves({});

    const result = await handler(
      makeEvent('PUT /v1/me/goal', { body: JSON.stringify({ goal: 'pickleball' }) }),
    );

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body ?? '{}');
    expect(body.currentGoal).toBe('pickleball');
    expect(body.goalSetAt).toBeDefined();
  });

  it('rejects an invalid goal with 400', async () => {
    const result = await handler(
      makeEvent('PUT /v1/me/goal', { body: JSON.stringify({ goal: 'not-a-real-goal' }) }),
    );

    expect(result.statusCode).toBe(400);
  });

  it('returns 401 when the JWT has no sub claim', async () => {
    const event = makeEvent('GET /v1/me', {
      requestContext: {
        authorizer: { jwt: { claims: {}, scopes: [] } },
      } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer['requestContext'],
    });

    const result = await handler(event);

    expect(result.statusCode).toBe(401);
  });

  it('returns 404 for an unrecognized route', async () => {
    const result = await handler(makeEvent('DELETE /v1/me'));
    expect(result.statusCode).toBe(404);
  });
});
