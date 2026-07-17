import { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { KudosAward, KudosResponse } from '@fitness-coach/shared';
import { ddbDocClient } from '../lib/clients';
import { requireEnv } from '../lib/env';
import { getUserId, handleRoute, HttpError, jsonResponse } from '../lib/http';

const HISTORY_LIMIT = 25;

export async function handler(
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
): Promise<APIGatewayProxyStructuredResultV2> {
  return handleRoute(async () => {
    const userId = getUserId(event);

    if (event.routeKey !== 'GET /v1/kudos') {
      throw new HttpError(404, `Unhandled route: ${event.routeKey}`);
    }

    const tableName = requireEnv('KUDOS_LEDGER_TABLE_NAME');
    const totalResult = await ddbDocClient.send(
      new GetCommand({ TableName: tableName, Key: { userId, sk: 'TOTAL' } }),
    );
    const total = (totalResult.Item?.kudosTotal as number | undefined) ?? 0;

    const response: KudosResponse = { total };

    if (event.queryStringParameters?.history === 'true') {
      const historyResult = await ddbDocClient.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: 'userId = :userId AND begins_with(sk, :prefix)',
          ExpressionAttributeValues: { ':userId': userId, ':prefix': 'AWARD#' },
          ScanIndexForward: false,
          Limit: HISTORY_LIMIT,
        }),
      );
      response.history = ((historyResult.Items ?? []) as KudosAward[]).map((award) => ({
        title: award.title,
        kudosReward: award.kudosReward,
        achievedAt: award.timestamp,
      }));
    }

    return jsonResponse(200, response);
  });
}
