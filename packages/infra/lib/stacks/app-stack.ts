import * as path from 'node:path';
import { CfnOutput, Duration, RemovalPolicy, Stack, StackProps } from 'aws-cdk-lib';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as s3 from 'aws-cdk-lib/aws-s3';
import { HttpApi, HttpMethod, HttpStage } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpJwtAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { Construct } from 'constructs';
import { makeLambda } from '../constructs/lambda';

const BACKEND_HANDLERS_DIR = path.join(__dirname, '../../../backend/src/handlers');

export class AppStack extends Stack {
  public readonly userPool: cognito.UserPool;
  public readonly userPoolClient: cognito.UserPoolClient;

  public readonly usersTable: dynamodb.Table;
  public readonly healthAggregatesTable: dynamodb.Table;
  public readonly activityCatalogTable: dynamodb.Table;
  public readonly feedbackEventsTable: dynamodb.Table;
  public readonly kudosLedgerTable: dynamodb.Table;

  public readonly dataLakeBucket: s3.Bucket;

  public readonly httpApi: HttpApi;

  /** Every request-path Lambda in this stack, so OpsStack's kill switch can scope itself to exactly these. */
  public readonly lambdaFunctions: NodejsFunction[] = [];

  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    // --- Auth ---
    this.userPool = new cognito.UserPool(this, 'UserPool', {
      userPoolName: 'fitness-coach-users',
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true },
      passwordPolicy: {
        minLength: 8,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: false,
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    this.userPoolClient = this.userPool.addClient('MobileAppClient', {
      authFlows: {
        userSrp: true,
      },
      oAuth: {
        flows: { authorizationCodeGrant: false },
      },
      accessTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(30),
      preventUserExistenceErrors: true,
    });

    // --- Data layer (all on-demand, no provisioned throughput to manage) ---
    this.usersTable = new dynamodb.Table(this, 'UsersTable', {
      tableName: 'fc-users',
      partitionKey: { name: 'userId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    this.healthAggregatesTable = new dynamodb.Table(this, 'HealthAggregatesTable', {
      tableName: 'fc-health-aggregates',
      partitionKey: { name: 'userId', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'date', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // Small, hand-authored catalog (a few dozen entries) — no GSI, Lambdas
    // Scan + filter in memory. Revisit with a goalTag GSI if this ever grows
    // past a few hundred entries.
    this.activityCatalogTable = new dynamodb.Table(this, 'ActivityCatalogTable', {
      tableName: 'fc-activity-catalog',
      partitionKey: { name: 'activityId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    this.feedbackEventsTable = new dynamodb.Table(this, 'FeedbackEventsTable', {
      tableName: 'fc-feedback-events',
      partitionKey: { name: 'userId', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'sk', type: dynamodb.AttributeType.STRING }, // `${timestamp}#${activityId}`
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    this.kudosLedgerTable = new dynamodb.Table(this, 'KudosLedgerTable', {
      tableName: 'fc-kudos-ledger',
      partitionKey: { name: 'userId', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'sk', type: dynamodb.AttributeType.STRING }, // TOTAL | MILESTONE#<id> | AWARD#<ts>#<id>
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // --- Raw sample data lake ---
    // Intelligent-Tiering over hand-tuned day thresholds: no retrieval fees
    // and one fewer knob to get wrong. Raw samples are kept indefinitely
    // (future ML-training input), just tiered down as they age.
    this.dataLakeBucket = new s3.Bucket(this, 'DataLakeBucket', {
      bucketName: undefined, // let CDK generate a globally-unique name
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      lifecycleRules: [
        {
          id: 'intelligent-tiering',
          transitions: [
            {
              storageClass: s3.StorageClass.INTELLIGENT_TIERING,
              transitionAfter: Duration.days(0),
            },
          ],
        },
      ],
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // --- HTTP API ---
    this.httpApi = new HttpApi(this, 'HttpApi', {
      apiName: 'fitness-coach-api',
      createDefaultStage: false,
    });

    // Second, independent guardrail against a runaway client/bug alongside
    // the Lambda reserved-concurrency cap: bounds request volume before it
    // ever reaches a function. Configured on an explicit stage because
    // HttpApi's auto-created default stage doesn't expose throttle settings.
    new HttpStage(this, 'DefaultStage', {
      httpApi: this.httpApi,
      stageName: '$default',
      autoDeploy: true,
      throttle: { rateLimit: 10, burstLimit: 20 },
    });

    const jwtAuthorizer = new HttpJwtAuthorizer('CognitoAuthorizer', this.userPool.userPoolProviderUrl, {
      jwtAudience: [this.userPoolClient.userPoolClientId],
    });

    const userHandler = makeLambda(this, 'UserHandler', {
      entry: path.join(BACKEND_HANDLERS_DIR, 'userHandler.ts'),
      environment: { USERS_TABLE_NAME: this.usersTable.tableName },
    });
    this.usersTable.grantReadWriteData(userHandler);
    this.lambdaFunctions.push(userHandler);

    const healthDataHandler = makeLambda(this, 'HealthDataHandler', {
      entry: path.join(BACKEND_HANDLERS_DIR, 'healthDataHandler.ts'),
      environment: {
        HEALTH_AGGREGATES_TABLE_NAME: this.healthAggregatesTable.tableName,
        DATA_LAKE_BUCKET_NAME: this.dataLakeBucket.bucketName,
      },
    });
    this.healthAggregatesTable.grantReadWriteData(healthDataHandler);
    this.dataLakeBucket.grantWrite(healthDataHandler);
    this.lambdaFunctions.push(healthDataHandler);

    const suggestionHandler = makeLambda(this, 'SuggestionHandler', {
      entry: path.join(BACKEND_HANDLERS_DIR, 'suggestionHandler.ts'),
      environment: {
        USERS_TABLE_NAME: this.usersTable.tableName,
        HEALTH_AGGREGATES_TABLE_NAME: this.healthAggregatesTable.tableName,
        FEEDBACK_EVENTS_TABLE_NAME: this.feedbackEventsTable.tableName,
        ACTIVITY_CATALOG_TABLE_NAME: this.activityCatalogTable.tableName,
      },
    });
    this.usersTable.grantReadWriteData(suggestionHandler);
    this.healthAggregatesTable.grantReadData(suggestionHandler);
    this.feedbackEventsTable.grantReadWriteData(suggestionHandler);
    this.activityCatalogTable.grantReadData(suggestionHandler);
    this.lambdaFunctions.push(suggestionHandler);

    const kudosHandler = makeLambda(this, 'KudosHandler', {
      entry: path.join(BACKEND_HANDLERS_DIR, 'kudosHandler.ts'),
      environment: { KUDOS_LEDGER_TABLE_NAME: this.kudosLedgerTable.tableName },
    });
    this.kudosLedgerTable.grantReadData(kudosHandler);
    this.lambdaFunctions.push(kudosHandler);

    const userIntegration = new HttpLambdaIntegration('UserIntegration', userHandler);
    const healthDataIntegration = new HttpLambdaIntegration('HealthDataIntegration', healthDataHandler);
    const suggestionIntegration = new HttpLambdaIntegration('SuggestionIntegration', suggestionHandler);
    const kudosIntegration = new HttpLambdaIntegration('KudosIntegration', kudosHandler);

    this.httpApi.addRoutes({
      path: '/v1/me',
      methods: [HttpMethod.GET],
      integration: userIntegration,
      authorizer: jwtAuthorizer,
    });
    this.httpApi.addRoutes({
      path: '/v1/me/goal',
      methods: [HttpMethod.PUT],
      integration: userIntegration,
      authorizer: jwtAuthorizer,
    });
    this.httpApi.addRoutes({
      path: '/v1/health-samples',
      methods: [HttpMethod.POST],
      integration: healthDataIntegration,
      authorizer: jwtAuthorizer,
    });
    this.httpApi.addRoutes({
      path: '/v1/health-aggregates',
      methods: [HttpMethod.GET],
      integration: healthDataIntegration,
      authorizer: jwtAuthorizer,
    });
    this.httpApi.addRoutes({
      path: '/v1/self-report',
      methods: [HttpMethod.POST],
      integration: healthDataIntegration,
      authorizer: jwtAuthorizer,
    });
    this.httpApi.addRoutes({
      path: '/v1/suggestion',
      methods: [HttpMethod.GET],
      integration: suggestionIntegration,
      authorizer: jwtAuthorizer,
    });
    this.httpApi.addRoutes({
      path: '/v1/suggestion/feedback',
      methods: [HttpMethod.POST],
      integration: suggestionIntegration,
      authorizer: jwtAuthorizer,
    });
    this.httpApi.addRoutes({
      path: '/v1/feedback/history',
      methods: [HttpMethod.GET],
      integration: suggestionIntegration,
      authorizer: jwtAuthorizer,
    });
    this.httpApi.addRoutes({
      path: '/v1/activities/{activityId}',
      methods: [HttpMethod.GET],
      integration: suggestionIntegration,
      authorizer: jwtAuthorizer,
    });
    this.httpApi.addRoutes({
      path: '/v1/kudos',
      methods: [HttpMethod.GET],
      integration: kudosIntegration,
      authorizer: jwtAuthorizer,
    });

    new CfnOutput(this, 'UserPoolId', { value: this.userPool.userPoolId });
    new CfnOutput(this, 'UserPoolClientId', { value: this.userPoolClient.userPoolClientId });
    new CfnOutput(this, 'ApiUrl', { value: this.httpApi.apiEndpoint });
  }
}
