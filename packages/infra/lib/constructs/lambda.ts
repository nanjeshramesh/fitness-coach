import { Duration } from 'aws-cdk-lib';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { NodejsFunction, NodejsFunctionProps } from 'aws-cdk-lib/aws-lambda-nodejs';
import { Runtime } from 'aws-cdk-lib/aws-lambda';
import { Construct } from 'constructs';

/**
 * Every Lambda in this app goes through here so the cost guardrails
 * (reserved concurrency, log retention) stay consistent without repeating
 * them at each call site.
 */
export function makeLambda(scope: Construct, id: string, props: NodejsFunctionProps): NodejsFunction {
  const fn = new NodejsFunction(scope, id, {
    runtime: Runtime.NODEJS_20_X,
    memorySize: 256,
    timeout: Duration.seconds(10),
    reservedConcurrentExecutions: 5,
    bundling: { minify: true, sourceMap: false },
    ...props,
  });

  new LogGroup(scope, `${id}LogGroup`, {
    logGroupName: `/aws/lambda/${fn.functionName}`,
    retention: RetentionDays.TWO_WEEKS,
  });

  return fn;
}
