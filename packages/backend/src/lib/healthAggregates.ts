import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { HealthAggregate } from '@fitness-coach/shared';
import { ddbDocClient } from './clients';
import { requireEnv } from './env';

type AggregateFields = Omit<HealthAggregate, 'userId' | 'date' | 'updatedAt'>;

/**
 * Merges the given fields into the aggregate row for (userId, date),
 * creating it if absent. A read-then-write, not a DynamoDB UpdateExpression,
 * because callers pass a sparse, variable set of fields and this keeps the
 * merge logic in one readable place instead of building expressions by hand.
 */
export async function upsertHealthAggregate(
  userId: string,
  date: string,
  fields: Partial<AggregateFields>,
): Promise<HealthAggregate> {
  const tableName = requireEnv('HEALTH_AGGREGATES_TABLE_NAME');

  const existing = await ddbDocClient.send(new GetCommand({ TableName: tableName, Key: { userId, date } }));
  const current = (existing.Item as HealthAggregate | undefined) ?? { userId, date, updatedAt: '' };

  const merged: HealthAggregate = {
    ...current,
    ...fields,
    userId,
    date,
    updatedAt: new Date().toISOString(),
  };

  await ddbDocClient.send(new PutCommand({ TableName: tableName, Item: merged }));
  return merged;
}
