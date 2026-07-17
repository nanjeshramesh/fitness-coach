import { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { Goal, UpdateGoalRequest, UserProfile } from '@fitness-coach/shared';
import { ddbDocClient } from '../lib/clients';
import { requireEnv } from '../lib/env';
import { getUserId, handleRoute, HttpError, jsonResponse, parseBody } from '../lib/http';

const GOALS: Goal[] = ['pickleball', 'swimming', 'sleep', 'recovery', 'overall'];

async function getOrCreateProfile(userId: string, email: string | undefined): Promise<UserProfile> {
  const tableName = requireEnv('USERS_TABLE_NAME');
  const existing = await ddbDocClient.send(new GetCommand({ TableName: tableName, Key: { userId } }));
  if (existing.Item) {
    return existing.Item as UserProfile;
  }

  const profile: UserProfile = {
    userId,
    email: email ?? '',
    createdAt: new Date().toISOString(),
  };
  await ddbDocClient.send(new PutCommand({ TableName: tableName, Item: profile }));
  return profile;
}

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
