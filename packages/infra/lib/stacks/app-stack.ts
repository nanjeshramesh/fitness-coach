import { Duration, RemovalPolicy, Stack, StackProps } from 'aws-cdk-lib';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as s3 from 'aws-cdk-lib/aws-s3';
import { Construct } from 'constructs';

export class AppStack extends Stack {
  public readonly userPool: cognito.UserPool;
  public readonly userPoolClient: cognito.UserPoolClient;

  public readonly usersTable: dynamodb.Table;
  public readonly healthAggregatesTable: dynamodb.Table;
  public readonly activityCatalogTable: dynamodb.Table;
  public readonly feedbackEventsTable: dynamodb.Table;
  public readonly kudosLedgerTable: dynamodb.Table;

  public readonly dataLakeBucket: s3.Bucket;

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
  }
}
