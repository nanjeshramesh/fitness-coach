#!/usr/bin/env node
import { App } from 'aws-cdk-lib';
import { AppStack } from '../lib/stacks/app-stack';
import { OpsStack } from '../lib/stacks/ops-stack';

const app = new App();

// Deliberately not hardcoded — this repo is public, and an email address
// baked into source would be published with it. Pass your own at deploy
// time: `cdk deploy --all -c alertEmail=you@example.com`.
const alertEmail = app.node.tryGetContext('alertEmail');
if (!alertEmail) {
  throw new Error(
    'Missing required context value "alertEmail". Pass it with: cdk deploy --all -c alertEmail=you@example.com',
  );
}

const appStack = new AppStack(app, 'FitnessCoachAppStack', {});

new OpsStack(app, 'FitnessCoachOpsStack', { appStack, alertEmail });
