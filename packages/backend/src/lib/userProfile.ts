import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { UserProfile } from '@fitness-coach/shared';
import { ddbDocClient } from './clients';
import { requireEnv } from './env';

export async function getOrCreateProfile(userId: string, email: string | undefined): Promise<UserProfile> {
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
