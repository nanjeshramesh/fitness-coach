import { mockClient } from 'aws-sdk-client-mock';
import { LambdaClient, PutFunctionConcurrencyCommand } from '@aws-sdk/client-lambda';
import { handler } from './costKillSwitch';

const lambdaMock = mockClient(LambdaClient);

beforeEach(() => {
  lambdaMock.reset();
  process.env.TARGET_FUNCTION_NAMES = 'fn-user,fn-health,fn-suggestion';
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('costKillSwitch', () => {
  it('zeroes reserved concurrency on every target function', async () => {
    lambdaMock.on(PutFunctionConcurrencyCommand).resolves({});

    await handler();

    const calls = lambdaMock.commandCalls(PutFunctionConcurrencyCommand);
    expect(calls).toHaveLength(3);
    expect(calls.map((c) => c.args[0].input.FunctionName).sort()).toEqual(['fn-health', 'fn-suggestion', 'fn-user']);
    for (const call of calls) {
      expect(call.args[0].input.ReservedConcurrentExecutions).toBe(0);
    }
  });
});
