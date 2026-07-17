/**
 * One-time (or re-run-safe) seed of the fc-activity-catalog DynamoDB table
 * from the hand-authored catalog in src/lib/recommendation/activityCatalog.ts.
 *
 * Not run as part of any build/test/deploy step — this needs real AWS
 * credentials and a deployed AppStack. Run manually after `cdk deploy`:
 *
 *   ACTIVITY_CATALOG_TABLE_NAME=<table name from stack output> \
 *     npx ts-node scripts/seedActivityCatalog.ts
 *
 * Safe to re-run: it overwrites each item by activityId (PutRequest, not
 * a create-if-not-exists), so editing activityCatalog.ts and re-running
 * this script is how you update the catalog post-deploy.
 */
import { BatchWriteCommand } from '@aws-sdk/lib-dynamodb';
import { ddbDocClient } from '../src/lib/clients';
import { ACTIVITY_CATALOG } from '../src/lib/recommendation/activityCatalog';

const BATCH_SIZE = 25; // DynamoDB BatchWriteItem limit

async function main(): Promise<void> {
  const tableName = process.env.ACTIVITY_CATALOG_TABLE_NAME;
  if (!tableName) {
    throw new Error('Set ACTIVITY_CATALOG_TABLE_NAME to the deployed table name before running this script.');
  }

  for (let i = 0; i < ACTIVITY_CATALOG.length; i += BATCH_SIZE) {
    const batch = ACTIVITY_CATALOG.slice(i, i + BATCH_SIZE);
    await ddbDocClient.send(
      new BatchWriteCommand({
        RequestItems: {
          [tableName]: batch.map((item) => ({ PutRequest: { Item: item } })),
        },
      }),
    );
    console.log(`Wrote ${batch.length} activities (${i + batch.length}/${ACTIVITY_CATALOG.length})`);
  }

  console.log('Done.');
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
