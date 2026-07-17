import { randomUUID } from 'node:crypto';
import { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { QueryCommand } from '@aws-sdk/lib-dynamodb';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { HealthSampleBatch, SelfReportRequest } from '@fitness-coach/shared';
import { ddbDocClient, s3Client } from '../lib/clients';
import { requireEnv } from '../lib/env';
import { upsertHealthAggregate } from '../lib/healthAggregates';
import { getUserId, handleRoute, HttpError, jsonResponse, parseBody } from '../lib/http';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_LOOKBACK_DAYS = 14;

function requireDate(date: unknown, field = 'date'): string {
  if (typeof date !== 'string' || !DATE_PATTERN.test(date)) {
    throw new HttpError(400, `${field} must be a YYYY-MM-DD string`);
  }
  return date;
}

async function ingestHealthSamples(
  userId: string,
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
): Promise<APIGatewayProxyStructuredResultV2> {
  const batch = parseBody<HealthSampleBatch>(event);
  const date = requireDate(batch.date);
  if (batch.source !== 'apple_health' && batch.source !== 'samsung_health') {
    throw new HttpError(400, 'source must be apple_health or samsung_health');
  }
  if (!Array.isArray(batch.samples)) {
    throw new HttpError(400, 'samples must be an array');
  }

  const bucket = requireEnv('DATA_LAKE_BUCKET_NAME');
  const key = `raw/${userId}/${date}/${randomUUID()}.json`;
  await s3Client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: JSON.stringify({ userId, date, source: batch.source, samples: batch.samples }),
      ContentType: 'application/json',
    }),
  );

  const aggregate = await upsertHealthAggregate(userId, date, {
    ...batch.aggregateUpdate,
    source: batch.source,
  });

  return jsonResponse(201, { stored: batch.samples.length, s3Key: key, aggregate });
}

async function getHealthAggregates(
  userId: string,
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
): Promise<APIGatewayProxyStructuredResultV2> {
  const daysParam = event.queryStringParameters?.days;
  const days = daysParam ? Number(daysParam) : DEFAULT_LOOKBACK_DAYS;
  if (!Number.isInteger(days) || days <= 0 || days > 365) {
    throw new HttpError(400, 'days must be an integer between 1 and 365');
  }

  const since = new Date();
  since.setUTCDate(since.getUTCDate() - days);
  const sinceDate = since.toISOString().slice(0, 10);

  const result = await ddbDocClient.send(
    new QueryCommand({
      TableName: requireEnv('HEALTH_AGGREGATES_TABLE_NAME'),
      KeyConditionExpression: 'userId = :userId AND #date >= :since',
      ExpressionAttributeNames: { '#date': 'date' },
      ExpressionAttributeValues: { ':userId': userId, ':since': sinceDate },
      ScanIndexForward: false,
    }),
  );

  return jsonResponse(200, { aggregates: result.Items ?? [] });
}

async function postSelfReport(
  userId: string,
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
): Promise<APIGatewayProxyStructuredResultV2> {
  const report = parseBody<SelfReportRequest>(event);
  const date = requireDate(report.date);

  if (report.painSelfReport === undefined && report.sorenessSelfReport === undefined) {
    throw new HttpError(400, 'At least one of painSelfReport or sorenessSelfReport is required');
  }

  const aggregate = await upsertHealthAggregate(userId, date, {
    painSelfReport: report.painSelfReport,
    sorenessSelfReport: report.sorenessSelfReport,
  });

  return jsonResponse(200, aggregate);
}

export async function handler(
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
): Promise<APIGatewayProxyStructuredResultV2> {
  return handleRoute(async () => {
    const userId = getUserId(event);

    switch (event.routeKey) {
      case 'POST /v1/health-samples':
        return ingestHealthSamples(userId, event);
      case 'GET /v1/health-aggregates':
        return getHealthAggregates(userId, event);
      case 'POST /v1/self-report':
        return postSelfReport(userId, event);
      default:
        throw new HttpError(404, `Unhandled route: ${event.routeKey}`);
    }
  });
}
