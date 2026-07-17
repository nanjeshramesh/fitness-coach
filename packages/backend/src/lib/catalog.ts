import { ScanCommand } from '@aws-sdk/lib-dynamodb';
import { ActivityCatalogEntry } from '@fitness-coach/shared';
import { ddbDocClient } from './clients';
import { requireEnv } from './env';

// The catalog is a few dozen hand-authored, rarely-written entries — a
// full Scan cached for the life of the warm Lambda container is simpler
// than a GSI and effectively free at this size. Revisit if it ever grows
// past a few hundred entries.
let cachedCatalog: ActivityCatalogEntry[] | null = null;

export async function getCatalog(): Promise<ActivityCatalogEntry[]> {
  if (cachedCatalog) return cachedCatalog;

  const result = await ddbDocClient.send(new ScanCommand({ TableName: requireEnv('ACTIVITY_CATALOG_TABLE_NAME') }));
  cachedCatalog = (result.Items as ActivityCatalogEntry[] | undefined) ?? [];
  return cachedCatalog;
}
