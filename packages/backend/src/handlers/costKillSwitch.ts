import { LambdaClient, PutFunctionConcurrencyCommand } from '@aws-sdk/client-lambda';
import { requireEnv } from '../lib/env';

const lambdaClient = new LambdaClient({});

/**
 * SNS-triggered (via the AWS Budgets 100%-actual-spend notification).
 * Zeroes reserved concurrency on this app's own Lambdas so a runaway bug
 * or abuse loop can't keep spending once the budget is blown, without
 * touching the AWS account's IAM identity (unlike a Budgets IAM-deny
 * Action, which risks locking the account owner out of fixing things).
 * Deliberately excludes itself from the target list — see OpsStack.
 */
export async function handler(): Promise<void> {
  const targetFunctionNames = requireEnv('TARGET_FUNCTION_NAMES').split(',').filter(Boolean);

  await Promise.all(
    targetFunctionNames.map((functionName) =>
      lambdaClient.send(
        new PutFunctionConcurrencyCommand({ FunctionName: functionName, ReservedConcurrentExecutions: 0 }),
      ),
    ),
  );

  console.error(
    `Cost kill switch triggered: set reserved concurrency to 0 on [${targetFunctionNames.join(', ')}]. ` +
      'Manual intervention required to restore service (AWS Budgets has no automatic un-trip).',
  );
}
