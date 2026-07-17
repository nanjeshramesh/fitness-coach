import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda';
import { handler } from './healthDataHandler';

const ddbMock = mockClient(DynamoDBDocumentClient);
const s3Mock = mockClient(S3Client);

function makeEvent(
  routeKey: string,
  overrides: Partial<APIGatewayProxyEventV2WithJWTAuthorizer> = {},
): APIGatewayProxyEventV2WithJWTAuthorizer {
  return {
    version: '2.0',
    routeKey,
    rawPath: '/v1/health-samples',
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
  s3Mock.reset();
  process.env.HEALTH_AGGREGATES_TABLE_NAME = 'fc-health-aggregates';
  process.env.DATA_LAKE_BUCKET_NAME = 'fc-data-lake';
});

describe('healthDataHandler', () => {
  it('stores raw samples in S3 and upserts the daily aggregate', async () => {
    ddbMock.on(GetCommand).resolves({ Item: undefined });
    ddbMock.on(PutCommand).resolves({});
    s3Mock.on(PutObjectCommand).resolves({});

    const result = await handler(
      makeEvent('POST /v1/health-samples', {
        body: JSON.stringify({
          source: 'apple_health',
          date: '2026-07-16',
          samples: [{ type: 'steps', value: 500 }],
          aggregateUpdate: { steps: 8000 },
        }),
      }),
    );

    expect(result.statusCode).toBe(201);
    expect(s3Mock.commandCalls(PutObjectCommand)).toHaveLength(1);
    const s3Call = s3Mock.commandCalls(PutObjectCommand)[0];
    expect(s3Call.args[0].input.Key).toMatch(/^raw\/user-123\/2026-07-16\/.+\.json$/);

    const body = JSON.parse(result.body ?? '{}');
    expect(body.aggregate.steps).toBe(8000);
  });

  it('rejects an invalid source with 400', async () => {
    const result = await handler(
      makeEvent('POST /v1/health-samples', {
        body: JSON.stringify({ source: 'fitbit', date: '2026-07-16', samples: [] }),
      }),
    );
    expect(result.statusCode).toBe(400);
  });

  it('queries recent aggregates with a default 14-day lookback', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [{ userId: 'user-123', date: '2026-07-16', steps: 8000 }] });

    const result = await handler(makeEvent('GET /v1/health-aggregates', { rawPath: '/v1/health-aggregates' }));

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body ?? '{}');
    expect(body.aggregates).toHaveLength(1);
    const call = ddbMock.commandCalls(QueryCommand)[0];
    expect(call.args[0].input.ExpressionAttributeValues).toMatchObject({ ':userId': 'user-123' });
  });

  it('rejects an out-of-range days query param with 400', async () => {
    const result = await handler(
      makeEvent('GET /v1/health-aggregates', { queryStringParameters: { days: '9999' } }),
    );
    expect(result.statusCode).toBe(400);
  });

  it('merges a self-report into the daily aggregate', async () => {
    ddbMock.on(GetCommand).resolves({
      Item: { userId: 'user-123', date: '2026-07-16', steps: 8000, updatedAt: '2026-07-16T00:00:00.000Z' },
    });
    ddbMock.on(PutCommand).resolves({});

    const result = await handler(
      makeEvent('POST /v1/self-report', {
        body: JSON.stringify({ date: '2026-07-16', painSelfReport: 3 }),
      }),
    );

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body ?? '{}');
    expect(body.painSelfReport).toBe(3);
    expect(body.steps).toBe(8000); // preserved from the existing row
  });

  it('rejects a self-report with no report fields', async () => {
    const result = await handler(
      makeEvent('POST /v1/self-report', { body: JSON.stringify({ date: '2026-07-16' }) }),
    );
    expect(result.statusCode).toBe(400);
  });
});
