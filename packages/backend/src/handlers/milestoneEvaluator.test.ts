import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, ScanCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import { HealthAggregate, UserProfile } from '@fitness-coach/shared';
import { handler } from './milestoneEvaluator';

const ddbMock = mockClient(DynamoDBDocumentClient);
const snsMock = mockClient(SNSClient);

function aggregate(date: string, overrides: Partial<HealthAggregate> = {}): HealthAggregate {
  return { userId: 'u1', date, updatedAt: '2026-07-01T00:00:00.000Z', ...overrides };
}

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-07-17T13:00:00.000Z')); // anchor date = 2026-07-16
  ddbMock.reset();
  snsMock.reset();
  process.env.USERS_TABLE_NAME = 'fc-users';
  process.env.HEALTH_AGGREGATES_TABLE_NAME = 'fc-health-aggregates';
  process.env.FEEDBACK_EVENTS_TABLE_NAME = 'fc-feedback-events';
  process.env.KUDOS_LEDGER_TABLE_NAME = 'fc-kudos-ledger';
  process.env.REWARD_NOTIFICATIONS_TOPIC_ARN = 'arn:aws:sns:us-east-1:111111111111:fc-reward-notifications';

  // defaults: no prior progress, no feedback, no prior kudos
  ddbMock.on(GetCommand).resolves({ Item: undefined });
  ddbMock.on(QueryCommand).resolves({ Items: [], Count: 0 });
  ddbMock.on(UpdateCommand).resolves({ Attributes: { kudosTotal: 20 } });
  ddbMock.on(PutCommand).resolves({});
  snsMock.on(PublishCommand).resolves({});
});

afterEach(() => {
  jest.useRealTimers();
});

const USER: UserProfile = { userId: 'u1', email: 'a@b.com', createdAt: '2026-01-01T00:00:00.000Z' };

describe('milestoneEvaluator', () => {
  it('awards the 7-day streak milestone when 7 consecutive workout days exist', async () => {
    ddbMock.on(ScanCommand).resolves({ Items: [USER] });

    // painSelfReport is set so this doesn't also trigger the pain-free-streak
    // milestone — keeps this test focused on the workout streak alone.
    const sevenDays = ['2026-07-10', '2026-07-11', '2026-07-12', '2026-07-13', '2026-07-14', '2026-07-15', '2026-07-16'].map(
      (date) => aggregate(date, { workoutMinutes: 30, painSelfReport: 5 }),
    );
    ddbMock
      .on(QueryCommand, { TableName: 'fc-health-aggregates' })
      .resolves({ Items: sevenDays });

    await handler();

    const awardPuts = ddbMock
      .commandCalls(PutCommand)
      .filter((call) => (call.args[0].input.Item as { sk?: string }).sk?.startsWith('AWARD#'));
    expect(awardPuts).toHaveLength(1);
    expect(awardPuts[0].args[0].input.Item).toMatchObject({ milestoneId: 'streak-workout-7', kudosReward: 20 });

    expect(snsMock.commandCalls(PublishCommand)).toHaveLength(1);
    const message = JSON.parse(snsMock.commandCalls(PublishCommand)[0].args[0].input.Message as string);
    expect(message.milestoneId).toBe('streak-workout-7');
  });

  it('does not award anything when no user has hit a milestone', async () => {
    ddbMock.on(ScanCommand).resolves({ Items: [USER] });
    ddbMock.on(QueryCommand, { TableName: 'fc-health-aggregates' }).resolves({ Items: [aggregate('2026-07-16', { workoutMinutes: 30 })] });

    await handler();

    expect(snsMock.commandCalls(PublishCommand)).toHaveLength(0);
  });

  it('does nothing when there are no users', async () => {
    ddbMock.on(ScanCommand).resolves({ Items: [] });

    await handler();

    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
    expect(snsMock.commandCalls(PublishCommand)).toHaveLength(0);
  });
});
