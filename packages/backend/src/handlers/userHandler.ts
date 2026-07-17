import { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { Goal, UpdateGoalRequest, UserProfile } from '@fitness-coach/shared';
import { ddbDocClient } from '../lib/clients';
import { requireEnv } from '../lib/env';
import { getUserId, handleRoute, HttpError, jsonResponse, parseBody } from '../lib/http';
import { getOrCreateProfile } from '../lib/userProfile';

const GOALS: Goal[] = ['pickleball', 'swimming', 'sleep', 'recovery', 'overall'];

export async function handler(
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
): Promise<APIGatewayProxyStructuredResultV2> {
  return handleRoute(async () => {
    const userId = getUserId(event);

    switch (event.routeKey) {
      case 'GET /v1/me': {
        const emailClaim = event.requestContext.authorizer?.jwt?.claims?.email;
        const profile = await getOrCreateProfile(userId, typeof emailClaim === 'string' ? emailClaim : undefined);
        return jsonResponse(200, profile);
      }

      case 'PUT /v1/me/goal': {
        const { goal } = parseBody<UpdateGoalRequest>(event);
        if (!GOALS.includes(goal)) {
          throw new HttpError(400, `goal must be one of: ${GOALS.join(', ')}`);
        }
        const profile = await getOrCreateProfile(userId, undefined);
        const updated: UserProfile = {
          ...profile,
          currentGoal: goal,
          goalSetAt: new Date().toISOString(),
        };
        await ddbDocClient.send(new PutCommand({ TableName: requireEnv('USERS_TABLE_NAME'), Item: updated }));
        return jsonResponse(200, updated);
      }

      default:
        throw new HttpError(404, `Unhandled route: ${event.routeKey}`);
    }
  });
}
