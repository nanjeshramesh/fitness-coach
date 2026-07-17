#!/usr/bin/env node
import { App } from 'aws-cdk-lib';
import { AppStack } from '../lib/stacks/app-stack';
import { OpsStack } from '../lib/stacks/ops-stack';

const app = new App();

new AppStack(app, 'FitnessCoachAppStack', {});

new OpsStack(app, 'FitnessCoachOpsStack', {});
