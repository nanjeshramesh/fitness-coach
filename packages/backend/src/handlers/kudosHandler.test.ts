import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda';
import { handler } from './kudosHandler';

const ddbMock = mockClient(DynamoDBDocumentClient);

function makeEvent(overrides: Partial<APIGatewayProxyEventV2WithJWTAuthorizer> = {}): APIGatewayProxyEventV2WithJWTAuthorizer {
  return {
    version: '2.0',
    routeKey: 'GET /v1/kudos',
    rawPath: '/v1/kudos',
    rawQueryString: '',
    headers: {},
    requestContext: {
      authorizer: { jwt: { claims: { sub: 'user-123' }, scopes: [] } },
    } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer['requestContext'],
    isBase64Encoded: false,
    ...overrides,
  } as APIGatewayProxyEventV2WithJWTAuthorizer;
}

beforeEach(() => {
  ddbMock.reset();
  process.env.KUDOS_LEDGER_TABLE_NAME = 'fc-kudos-ledger';
});

describe('kudosHandler', () => {
  it('returns 0 total when the user has no ledger item yet', async () => {
    ddbMock.on(GetCommand).resolves({ Item: undefined });

    const result = await handler(makeEvent());

    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body ?? '{}')).toEqual({ total: 0 });
  });

  it('returns the current total', async () => {
    ddbMock.on(GetCommand).resolves({ Item: { userId: 'user-123', sk: 'TOTAL', kudosTotal: 40 } });

    const result = await handler(makeEvent());

    expect(JSON.parse(result.body ?? '{}').total).toBe(40);
  });

  it('includes history when requested', async () => {
    ddbMock.on(GetCommand).resolves({ Item: { userId: 'user-123', sk: 'TOTAL', kudosTotal: 40 } });
    ddbMock.on(QueryCommand).resolves({
      Items: [{ title: '7-day streak', kudosReward: 10, timestamp: '2026-07-10T00:00:00.000Z' }],
    });

    const result = await handler(makeEvent({ queryStringParameters: { history: 'true' } }));

    const body = JSON.parse(result.body ?? '{}');
    expect(body.history).toHaveLength(1);
    expect(body.history[0].achievedAt).toBe('2026-07-10T00:00:00.000Z');
  });
});
