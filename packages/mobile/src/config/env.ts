/**
 * Populated post-deploy from AppStack's CfnOutputs (UserPoolId,
 * UserPoolClientId, ApiUrl) — see ARCHITECTURE.md's deployment runbook.
 * This file holds local-dev placeholders; a real build should override
 * these via `react-native-config` or a generated env file, not by editing
 * this one directly (keeps deploy-specific values out of source control).
 */
export const ENV = {
  API_BASE_URL: 'https://REPLACE_WITH_API_URL',
  COGNITO_USER_POOL_ID: 'REPLACE_WITH_USER_POOL_ID',
  COGNITO_CLIENT_ID: 'REPLACE_WITH_USER_POOL_CLIENT_ID',
  COGNITO_REGION: 'us-east-1',
};
