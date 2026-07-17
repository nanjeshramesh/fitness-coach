import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { ActivityCatalogEntry } from '@fitness-coach/shared';
import { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda';
import { handler } from './suggestionHandler';

const ddbMock = mockClient(DynamoDBDocumentClient);

const CATALOG_ITEM: ActivityCatalogEntry = {
  activityId: 'act-001',
  title: 'Wall-sit knee activation',
  description: 'desc',
  goalTags: ['pickleball'],
  category: 'knee-strengthening',
  targetSignals: [],
  intensity: 'low',
  bodyArea: ['knee'],
  durationMinutes: 10,
  instructions: ['do it'],
  version: 1,
  isActive: true,
};

function makeEvent(
  routeKey: string,
  overrides: Partial<APIGatewayProxyEventV2WithJWTAuthorizer> = {},
): APIGatewayProxyEventV2WithJWTAuthorizer {
  return {
    version: '2.0',
    routeKey,
    rawPath: '/v1/suggestion',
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
  process.env.USERS_TABLE_NAME = 'fc-users';
  process.env.HEALTH_AGGREGATES_TABLE_NAME = 'fc-health-aggregates';
  process.env.FEEDBACK_EVENTS_TABLE_NAME = 'fc-feedback-events';
  process.env.ACTIVITY_CATALOG_TABLE_NAME = 'fc-activity-catalog';
  ddbMock.on(ScanCommand).resolves({ Items: [CATALOG_ITEM] });
});

describe('suggestionHandler', () => {
  it('returns a suggestion when the user has a goal set', async () => {
    ddbMock.on(GetCommand).resolves({ Item: { userId: 'user-123', email: 'a@b.com', currentGoal: 'pickleball', createdAt: '2026-01-01T00:00:00.000Z' } });
    ddbMock.on(QueryCommand).resolves({ Items: [] });

    const result = await handler(makeEvent('GET /v1/suggestion'));

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body ?? '{}');
    expect(body.chosen.activityId).toBe('act-001');
    expect(body.reasoning).toBeDefined();
  });

  it('rejects a suggestion request when the user has no goal set', async () => {
    ddbMock.on(GetCommand).resolves({ Item: { userId: 'user-123', email: 'a@b.com', createdAt: '2026-01-01T00:00:00.000Z' } });

    const result = await handler(makeEvent('GET /v1/suggestion'));

    expect(result.statusCode).toBe(400);
  });

  it('records feedback with a 201', async () => {
    ddbMock.on(GetCommand).resolves({ Item: { userId: 'user-123', email: 'a@b.com', currentGoal: 'pickleball', createdAt: '2026-01-01T00:00:00.000Z' } });
    ddbMock.on(PutCommand).resolves({});

    const result = await handler(
      makeEvent('POST /v1/suggestion/feedback', {
        body: JSON.stringify({ activityId: 'act-001', category: 'knee-strengthening', rating: 'helpful' }),
      }),
    );

    expect(result.statusCode).toBe(201);
    const putCall = ddbMock.commandCalls(PutCommand)[0];
    expect(putCall.args[0].input.Item).toMatchObject({ activityId: 'act-001', rating: 'helpful' });
    expect((putCall.args[0].input.Item as { sk: string }).sk).toMatch(/^.+#act-001#.+$/);
  });

  it('rejects feedback with an invalid rating', async () => {
    const result = await handler(
      makeEvent('POST /v1/suggestion/feedback', {
        body: JSON.stringify({ activityId: 'act-001', category: 'knee-strengthening', rating: 'meh' }),
      }),
    );
    expect(result.statusCode).toBe(400);
  });

  it('returns feedback history', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [{ userId: 'user-123', activityId: 'act-001', rating: 'helpful' }] });

    const result = await handler(makeEvent('GET /v1/feedback/history'));

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body ?? '{}');
    expect(body.feedback).toHaveLength(1);
  });

  it('returns activity detail when found', async () => {
    ddbMock.on(GetCommand).resolves({ Item: CATALOG_ITEM });

    const result = await handler(
      makeEvent('GET /v1/activities/{activityId}', { pathParameters: { activityId: 'act-001' } }),
    );

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body ?? '{}');
    expect(body.activityId).toBe('act-001');
  });

  it('returns 404 when activity is not found', async () => {
    ddbMock.on(GetCommand).resolves({ Item: undefined });

    const result = await handler(
      makeEvent('GET /v1/activities/{activityId}', { pathParameters: { activityId: 'nope' } }),
    );

    expect(result.statusCode).toBe(404);
  });
});
