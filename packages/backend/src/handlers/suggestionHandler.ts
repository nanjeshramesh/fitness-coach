import { randomUUID } from 'node:crypto';
import { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { FeedbackEvent, HealthAggregate, Rating, SuggestionFeedbackRequest } from '@fitness-coach/shared';
import { ddbDocClient } from '../lib/clients';
import { requireEnv } from '../lib/env';
import { getUserId, handleRoute, HttpError, jsonResponse, parseBody } from '../lib/http';
import { getOrCreateProfile } from '../lib/userProfile';
import { getCatalog } from '../lib/catalog';
import { deriveSignals, getRecommendationEngine } from '../lib/recommendation';

const RATINGS: Rating[] = ['helpful', 'too_easy', 'too_hard', 'painful'];
const SIGNAL_LOOKBACK_DAYS = 14;
const FEEDBACK_HISTORY_LIMIT = 20;

async function getSuggestion(
  userId: string,
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
): Promise<APIGatewayProxyStructuredResultV2> {
  const emailClaim = event.requestContext.authorizer?.jwt?.claims?.email;
  const profile = await getOrCreateProfile(userId, typeof emailClaim === 'string' ? emailClaim : undefined);
  if (!profile.currentGoal) {
    throw new HttpError(400, 'Set a goal with PUT /v1/me/goal before requesting a suggestion');
  }

  const since = new Date();
  since.setUTCDate(since.getUTCDate() - SIGNAL_LOOKBACK_DAYS);
  const sinceDate = since.toISOString().slice(0, 10);

  const [aggregatesResult, feedbackResult, catalog] = await Promise.all([
    ddbDocClient.send(
      new QueryCommand({
        TableName: requireEnv('HEALTH_AGGREGATES_TABLE_NAME'),
        KeyConditionExpression: 'userId = :userId AND #date >= :since',
        ExpressionAttributeNames: { '#date': 'date' },
        ExpressionAttributeValues: { ':userId': userId, ':since': sinceDate },
      }),
    ),
    ddbDocClient.send(
      new QueryCommand({
        TableName: requireEnv('FEEDBACK_EVENTS_TABLE_NAME'),
        KeyConditionExpression: 'userId = :userId',
        ExpressionAttributeValues: { ':userId': userId },
        ScanIndexForward: false,
        Limit: FEEDBACK_HISTORY_LIMIT,
      }),
    ),
    getCatalog(),
  ]);

  const derivedSignals = deriveSignals((aggregatesResult.Items ?? []) as HealthAggregate[]);
  const recentFeedback = (feedbackResult.Items ?? []) as FeedbackEvent[];

  const engine = getRecommendationEngine();
  const suggestion = engine.suggest({
    goal: profile.currentGoal,
    derivedSignals,
    recentFeedback,
    catalog,
  });

  return jsonResponse(200, suggestion);
}

async function postFeedback(
  userId: string,
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
): Promise<APIGatewayProxyStructuredResultV2> {
  const body = parseBody<SuggestionFeedbackRequest>(event);
  if (!body.activityId || !body.category) {
    throw new HttpError(400, 'activityId and category are required');
  }
  if (!RATINGS.includes(body.rating)) {
    throw new HttpError(400, `rating must be one of: ${RATINGS.join(', ')}`);
  }

  const profile = await getOrCreateProfile(userId, undefined);
  const timestamp = new Date().toISOString();
  const feedbackEvent: FeedbackEvent = {
    userId,
    timestamp,
    activityId: body.activityId,
    category: body.category,
    rating: body.rating,
    goalAtTimeOfSuggestion: profile.currentGoal ?? 'overall',
  };

  await ddbDocClient.send(
    new PutCommand({
      TableName: requireEnv('FEEDBACK_EVENTS_TABLE_NAME'),
      Item: { ...feedbackEvent, sk: `${timestamp}#${body.activityId}#${randomUUID()}` },
    }),
  );

  return jsonResponse(201, feedbackEvent);
}

async function getFeedbackHistory(userId: string): Promise<APIGatewayProxyStructuredResultV2> {
  const result = await ddbDocClient.send(
    new QueryCommand({
      TableName: requireEnv('FEEDBACK_EVENTS_TABLE_NAME'),
      KeyConditionExpression: 'userId = :userId',
      ExpressionAttributeValues: { ':userId': userId },
      ScanIndexForward: false,
      Limit: FEEDBACK_HISTORY_LIMIT,
    }),
  );
  return jsonResponse(200, { feedback: result.Items ?? [] });
}

async function getActivityDetail(event: APIGatewayProxyEventV2WithJWTAuthorizer): Promise<APIGatewayProxyStructuredResultV2> {
  const activityId = event.pathParameters?.activityId;
  if (!activityId) {
    throw new HttpError(400, 'activityId path parameter is required');
  }

  const result = await ddbDocClient.send(
    new GetCommand({ TableName: requireEnv('ACTIVITY_CATALOG_TABLE_NAME'), Key: { activityId } }),
  );
  if (!result.Item) {
    throw new HttpError(404, `No activity found with id ${activityId}`);
  }
  return jsonResponse(200, result.Item);
}

export async function handler(
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
): Promise<APIGatewayProxyStructuredResultV2> {
  return handleRoute(async () => {
    const userId = getUserId(event);

    switch (event.routeKey) {
      case 'GET /v1/suggestion':
        return getSuggestion(userId, event);
      case 'POST /v1/suggestion/feedback':
        return postFeedback(userId, event);
      case 'GET /v1/feedback/history':
        return getFeedbackHistory(userId);
      case 'GET /v1/activities/{activityId}':
        return getActivityDetail(event);
      default:
        throw new HttpError(404, `Unhandled route: ${event.routeKey}`);
    }
  });
}
