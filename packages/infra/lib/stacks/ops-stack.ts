import * as path from 'node:path';
import { CfnOutput, Stack, StackProps } from 'aws-cdk-lib';
import { CfnBudget } from 'aws-cdk-lib/aws-budgets';
import { Rule, Schedule } from 'aws-cdk-lib/aws-events';
import { LambdaFunction } from 'aws-cdk-lib/aws-events-targets';
import { PolicyStatement, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { Topic } from 'aws-cdk-lib/aws-sns';
import { EmailSubscription, LambdaSubscription } from 'aws-cdk-lib/aws-sns-subscriptions';
import { Construct } from 'constructs';
import { makeLambda } from '../constructs/lambda';
import { AppStack } from './app-stack';

const BACKEND_HANDLERS_DIR = path.join(__dirname, '../../../backend/src/handlers');

export interface OpsStackProps extends StackProps {
  appStack: AppStack;
  /** Email to receive reward notifications and cost-guardrail alerts. */
  alertEmail: string;
}

export class OpsStack extends Stack {
  constructor(scope: Construct, id: string, props: OpsStackProps) {
    super(scope, id, props);

    const { appStack, alertEmail } = props;

    // --- Milestones / Kudos ---
    const rewardTopic = new Topic(this, 'RewardNotificationsTopic', { topicName: 'fc-reward-notifications' });
    rewardTopic.addSubscription(new EmailSubscription(alertEmail));

    const milestoneEvaluator = makeLambda(this, 'MilestoneEvaluator', {
      entry: path.join(BACKEND_HANDLERS_DIR, 'milestoneEvaluator.ts'),
      environment: {
        USERS_TABLE_NAME: appStack.usersTable.tableName,
        HEALTH_AGGREGATES_TABLE_NAME: appStack.healthAggregatesTable.tableName,
        FEEDBACK_EVENTS_TABLE_NAME: appStack.feedbackEventsTable.tableName,
        KUDOS_LEDGER_TABLE_NAME: appStack.kudosLedgerTable.tableName,
        REWARD_NOTIFICATIONS_TOPIC_ARN: rewardTopic.topicArn,
      },
    });
    appStack.usersTable.grantReadData(milestoneEvaluator);
    appStack.healthAggregatesTable.grantReadData(milestoneEvaluator);
    appStack.feedbackEventsTable.grantReadData(milestoneEvaluator);
    appStack.kudosLedgerTable.grantReadWriteData(milestoneEvaluator);
    rewardTopic.grantPublish(milestoneEvaluator);

    new Rule(this, 'DailyMilestoneEvaluationRule', {
      // 1pm UTC — configurable; picked so it runs after most users in most
      // timezones have logged at least some of the day's activity.
      schedule: Schedule.cron({ minute: '0', hour: '13' }),
      targets: [new LambdaFunction(milestoneEvaluator)],
    });

    // --- Cost guardrails ---
    // 50%/80% actual and 100% forecasted are plain email warnings sent
    // directly by AWS Budgets (no SNS involved). Only the 100%-actual
    // notification routes through this topic, which fans out to both an
    // email ("the kill switch just tripped") and the kill-switch Lambda.
    const killSwitchTopic = new Topic(this, 'KillSwitchTopic', { topicName: 'fc-cost-kill-switch' });
    killSwitchTopic.addSubscription(new EmailSubscription(alertEmail));
    killSwitchTopic.grantPublish(new ServicePrincipal('budgets.amazonaws.com'));

    // Every request-path Lambda plus the milestone evaluator — deliberately
    // excludes costKillSwitch itself so it stays invokable for future
    // budget signals instead of self-throttling to zero on first trip.
    const killSwitchTargets = [...appStack.lambdaFunctions, milestoneEvaluator];

    const costKillSwitch = makeLambda(this, 'CostKillSwitch', {
      entry: path.join(BACKEND_HANDLERS_DIR, 'costKillSwitch.ts'),
      environment: { TARGET_FUNCTION_NAMES: killSwitchTargets.map((fn) => fn.functionName).join(',') },
    });
    costKillSwitch.addToRolePolicy(
      new PolicyStatement({
        actions: ['lambda:PutFunctionConcurrency'],
        resources: killSwitchTargets.map((fn) => fn.functionArn),
      }),
    );
    killSwitchTopic.addSubscription(new LambdaSubscription(costKillSwitch));

    // AWS Budgets "Actions" only support IAM-deny/SCP/EC2-RDS-stop — none
    // of which fit a personal, non-Organizations account without risking
    // locking the account owner out. This SNS-notification path is the
    // safer equivalent: it reaches a Lambda that scopes itself to just
    // this app's own functions.
    new CfnBudget(this, 'AnnualBudget', {
      budget: {
        budgetName: 'fitness-coach-annual-budget',
        budgetType: 'COST',
        timeUnit: 'ANNUALLY',
        budgetLimit: { amount: 100, unit: 'USD' },
      },
      notificationsWithSubscribers: [
        {
          notification: { notificationType: 'ACTUAL', comparisonOperator: 'GREATER_THAN', threshold: 50, thresholdType: 'PERCENTAGE' },
          subscribers: [{ subscriptionType: 'EMAIL', address: alertEmail }],
        },
        {
          notification: { notificationType: 'ACTUAL', comparisonOperator: 'GREATER_THAN', threshold: 80, thresholdType: 'PERCENTAGE' },
          subscribers: [{ subscriptionType: 'EMAIL', address: alertEmail }],
        },
        {
          notification: { notificationType: 'FORECASTED', comparisonOperator: 'GREATER_THAN', threshold: 100, thresholdType: 'PERCENTAGE' },
          subscribers: [{ subscriptionType: 'EMAIL', address: alertEmail }],
        },
        {
          // The only notification wired to the kill-switch topic — a real
          // spend breach, not a warning or a forecast.
          notification: { notificationType: 'ACTUAL', comparisonOperator: 'GREATER_THAN', threshold: 100, thresholdType: 'PERCENTAGE' },
          subscribers: [
            { subscriptionType: 'EMAIL', address: alertEmail },
            { subscriptionType: 'SNS', address: killSwitchTopic.topicArn },
          ],
        },
      ],
    });

    new CfnOutput(this, 'RewardNotificationsTopicArn', { value: rewardTopic.topicArn });
    new CfnOutput(this, 'KillSwitchTopicArn', { value: killSwitchTopic.topicArn });
  }
}
