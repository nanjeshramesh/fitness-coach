# Fitness Coach — Architecture

## Overview

Fitness Coach ingests Apple Health / Samsung Health (via Android Health Connect) data, lets a user
pick a goal (pickleball fitness, swimming fitness, sleep, recovery from play, or overall health),
and suggests a specific activity from a hand-authored catalog based on recent health signals. The
user rates each suggestion (helpful / too easy / too hard / painful); that feedback reshapes future
suggestions — a category that collects a "painful" rating is dropped entirely, which is the visible
"switch strategy" behavior. Hitting milestones (streaks, cumulative goals, pain-free stretches)
awards Kudos points.

The backend is a serverless AWS app deployed via CDK (TypeScript). Mobile is a bare React Native app
reading HealthKit (iOS) / Health Connect (Android).

```
                         ┌────────────────────┐
   React Native  ──────► │   HTTP API + JWT    │
   (iOS/Android)         │      authorizer     │
                         └─────────┬───────────┘
                                   │
              ┌────────────────────┼────────────────────┐
              ▼                    ▼                     ▼
      userHandler          healthDataHandler      suggestionHandler / kudosHandler
              │                    │                     │
              ▼                    ▼                     ▼
        fc-users          fc-health-aggregates   fc-activity-catalog
                           + S3 data lake         fc-feedback-events
                                                   fc-kudos-ledger

   EventBridge (daily) ──► milestoneEvaluator ──► SNS (reward notifications)

   AWS Budgets (100% actual) ──► SNS ──► costKillSwitch ──► zeroes Lambda concurrency
```

## Repo layout

npm workspaces — no extra build-cache tooling (Turborepo/Nx) needed for a project this size.

```
fitness-coach/
  packages/
    shared/   DTOs, DynamoDB item types, domain types shared by backend + mobile
    backend/  Lambda handlers + business logic (recommendation engine, milestone rules)
    infra/    CDK app (bin/fitness-coach.ts, lib/stacks/*.ts, lib/constructs/*.ts)
    mobile/   React Native app
  docs/
    ARCHITECTURE.md
```

`infra`'s `NodejsFunction` constructs point `entry` directly at `.ts` files in
`packages/backend/src/handlers/*.ts` — esbuild bundles at synth time, so there's no separate backend
build step to keep in sync with infra.

## CDK stacks

Two stacks, one CDK app (`packages/infra/bin/fitness-coach.ts`):

- **AppStack** (`lib/stacks/app-stack.ts`) — Cognito User Pool + App Client, 5 on-demand DynamoDB
  tables, the S3 data-lake bucket, and the HTTP API with 4 domain Lambdas behind a Cognito JWT
  authorizer. This is the always-on request path.
- **OpsStack** (`lib/stacks/ops-stack.ts`) — the EventBridge-triggered milestone evaluator, the SNS
  reward-notification topic, and the AWS Budgets cost guardrails (including the kill switch). This
  is the scheduled/ops path, kept separate from the request path.

This started as 5 stacks / 13 Lambdas (one per route) and was deliberately collapsed to 2 stacks / 6
Lambdas (one per domain, with simple `event.routeKey` switch-based internal routing) for
maintainability — fewer IAM roles, log groups, and CDK constructs to reason about at this project's
scale.

Every Lambda goes through `makeLambda()` (`lib/constructs/lambda.ts`), which applies reserved
concurrency (5) and an explicit `LogGroup` with 2-week retention — the two cost guardrails that
apply uniformly everywhere, defined once instead of per call site.

## Data model

All DynamoDB tables are on-demand (`PAY_PER_REQUEST`) — no provisioned throughput to manage, and no
idle cost. Multi-table by design: these tables share no access patterns that would benefit from
single-table modeling, and on-demand billing removes the usual "shared provisioned throughput"
reason to consolidate.

| Table | Key | Notes |
|---|---|---|
| `fc-users` | PK `userId` | Profile + `currentGoal`. |
| `fc-health-aggregates` | PK `userId`, SK `date` | Daily rollups (steps, HR, sleep, workout minutes, pain/soreness self-report). Range query covers "last N days" natively. |
| `fc-activity-catalog` | PK `activityId` | ~35 hand-authored entries. No GSI — Lambdas `Scan` + filter/cache in memory. Revisit with a `goalTag` GSI if this ever grows past a few hundred entries. |
| `fc-feedback-events` | PK `userId`, SK `sk` (`timestamp#activityId#uuid`) | Per-user feedback volume is tiny; `Query` + in-Lambda filtering, no GSI. |
| `fc-kudos-ledger` | PK `userId`, SK `sk` | `TOTAL` (kudos total, updated via `ADD`), `MILESTONE#<id>` (progress state), `AWARD#<timestamp>#<id>` (append-only award log). |

Raw wearable samples land in an S3 bucket (`healthDataHandler` writes directly via `PutObject` —
see "Dropped Kinesis Firehose" below) at `raw/{userId}/{date}/{uuid}.json`, tiered by
Intelligent-Tiering rather than hand-tuned lifecycle-day thresholds.

### Dropped Kinesis Firehose

The original design routed raw samples through a Kinesis Firehose delivery stream into S3 (a common
"data lake ingestion" pattern). This was cut in favor of a direct `S3.PutObject` call from
`healthDataHandler`: same end state (raw samples land in S3 for future ML use), one fewer AWS
service, and no `@aws-cdk/aws-kinesisfirehose-alpha` version-pinning risk (Firehose still has no
stable L2 CDK construct). Trade-off: more, smaller S3 objects instead of Firehose's batched ones —
irrelevant at personal-scale data volume, and Intelligent-Tiering handles the cost either way. Worth
revisiting only if per-user data volume grows enough that S3 PUT request costs become material.

## API reference

HTTP API (API Gateway v2), Cognito JWT authorizer (validates the **access token**, not the ID
token) on every route. One Lambda per *domain*, each doing simple `event.routeKey` switch-based
routing rather than pulling in a router library:

| Route | Method | Lambda |
|---|---|---|
| `/v1/me` | GET | `userHandler` |
| `/v1/me/goal` | PUT | `userHandler` |
| `/v1/health-samples` | POST | `healthDataHandler` |
| `/v1/health-aggregates` | GET | `healthDataHandler` |
| `/v1/self-report` | POST | `healthDataHandler` |
| `/v1/suggestion` | GET | `suggestionHandler` |
| `/v1/suggestion/feedback` | POST | `suggestionHandler` |
| `/v1/feedback/history` | GET | `suggestionHandler` |
| `/v1/activities/{activityId}` | GET | `suggestionHandler` |
| `/v1/kudos` | GET (`?history=true` optional) | `kudosHandler` |

Each Lambda's IAM role is scoped only to the tables/bucket it actually touches (see `app-stack.ts`).

## Recommendation engine

`packages/backend/src/lib/recommendation/`:

- `deriveSignals.ts` — pure function turning ~14 days of `fc-health-aggregates` rows into 0-10
  `DerivedSignals` (kneeStrainRisk, shoulderStrainRisk, sleepDebtScore, recoveryNeed,
  overallActivityLevel) via hand-tunable heuristics (documented inline). Not personalized — HRV/HR
  baselines vary a lot per person — which is exactly the gap a future ML engine would close.
- `activityCatalog.ts` — ~35 hand-authored `ActivityCatalogEntry` records across all 5 goals.
- `ruleBasedEngine.ts` — `RuleBasedEngine implements RecommendationEngine`. Scoring:
  1. Filter the catalog to the user's goal.
  2. Per category, look at the **last 3 feedback events for that category**: one `painful` rating
     excludes the category entirely (the visible "switch strategy"); ≥2 `too_hard` downweights it
     (×0.2); ≥2 `helpful` upweights it (×1.3); ≥2 `too_easy` keeps the weight but biases toward
     higher-intensity activities within the category.
  3. Score each remaining activity: `(1 + 2 × matching target-signal conditions) × category
     multiplier`, plus an intensity bonus when the too-easy bias applies.
  4. Cold start (no feedback yet): restrict to low-intensity activities for the goal.
  5. If *every* matching category has been excluded, fall back to the gentlest available activity
     rather than surfacing nothing.
- `index.ts` — `getRecommendationEngine()` factory, currently always returning `RuleBasedEngine`.
  **This is the ML swap seam**: a future `SageMakerEngine` or `BedrockEngine` implements the same
  `RecommendationEngine` interface (`suggest(input): SuggestionResult`) and swaps in here with zero
  changes to `suggestionHandler`, once there's enough labeled feedback to train on.

## Milestones / Kudos

`packages/backend/src/lib/milestones/`:

- `rules.ts` — hand-authored `MilestoneRule[]` (workout streaks at 7/30 days, pain-free stretches at
  7/14 days, cumulative suggestion counts at 10/50, a 100-kudos badge). Rules change rarely enough
  to ship via deploy rather than needing their own table.
- `evaluate.ts` — pure functions: `computeConsecutiveDayStreak` (walks backward from an anchor date
  through `fc-health-aggregates` rows) and `isAchievedNow` (repeatable milestones re-fire at each
  multiple of their target — e.g. the 7-day-streak rule fires again at 14, 21, ...; non-repeatable
  milestones are one-time badges).
- `awardKudos.ts` — atomically bumps the ledger total (`UpdateCommand` with `ADD`), logs an
  `AWARD#` event, updates `MILESTONE#` progress, and publishes to SNS.
- `handlers/milestoneEvaluator.ts` — EventBridge daily cron (1pm UTC, configurable in
  `ops-stack.ts`). Evaluates against **yesterday**, not today — the cron can run before a user syncs
  today's data, which would otherwise read as a broken streak. Does a full `Scan` of `fc-users`,
  then evaluates each user's rules sequentially. This is a known non-scaling shortcut, fine at
  solo/family scale; revisit (e.g. one invocation per user via EventBridge + SQS fan-out) if this
  ever needs to handle many users.

## Cost guardrails

Target: under $100/year.

1. **Reserved concurrency (5)** and **2-week CloudWatch log retention** on every Lambda, applied
   uniformly via `makeLambda()`.
2. **API Gateway throttling** (10 req/s, burst 20) on the HTTP API's `$default` stage — configured
   via an explicit `HttpStage` because `HttpApi`'s auto-created default stage doesn't expose
   throttle settings directly.
3. **AWS Budgets**, $100/year: email warnings at 50%/80% actual spend and 100% forecasted spend
   (sent directly by Budgets, no SNS involved).
4. **Cost kill switch**: the 100%-actual notification is the one exception — it routes through a
   dedicated SNS topic (`fc-cost-kill-switch`) that fans out to both an alert email and
   `costKillSwitch`, a Lambda that calls `PutFunctionConcurrency(0)` on this app's own Lambdas.
   AWS Budgets "Actions" (the formal feature) only support applying an IAM-deny policy, an SCP, or
   stopping EC2/RDS — none of which fit a personal, non-Organizations account without risking
   locking the account owner out of fixing the very thing being shut off. This SNS+Lambda path is
   the safer equivalent, scoped narrowly to just this app's function ARNs.
   `costKillSwitch` deliberately **excludes itself** from its own target list, so it stays invokable
   for a future budget signal instead of one-shot self-throttling to zero.
5. **S3 Intelligent-Tiering** on the data-lake bucket instead of hand-tuned lifecycle-day
   thresholds — no retrieval fees, one fewer knob to get wrong.

On-demand DynamoDB/S3 have no idle cost, so the actual runaway-spend risk in this architecture is a
Lambda-invocation storm — already bounded by (1) and (2). The kill switch and log/storage hygiene
are defense-in-depth on top of that, not because normal solo use is likely to approach $100/year
(Lambda's perpetual free tier alone covers 1M requests/month).

**Not yet set up** (needs a one-time manual step post-deploy, no clean CDK L2 exists): AWS Cost
Anomaly Detection, which catches spend spikes faster than Budgets' daily-cadence checks. Worth
enabling once via Console/CLI after the first deploy.

## Mobile app structure

Bare React Native + TypeScript (not Expo — HealthKit/Health Connect need custom native modules that
Expo Go can't load without ejecting to a dev client anyway).

```
packages/mobile/src/
  navigation/   RootNavigator (gates on auth, then on whether a goal is set) -> AuthNavigator | MainTabNavigator
  screens/      auth/, onboarding/, home/ (today's suggestion + rating buttons), kudos/, history/, settings/
  health/       HealthDataSource interface; AppleHealthKitSource / SamsungHealthConnectSource behind a Platform.OS switch
  api/          client.ts (typed fetch wrapper), auth.ts (Cognito SRP via amazon-cognito-identity-js)
  state/        AuthContext.tsx + a pure authReducer for the sign-in/refresh/sign-out state machine
  config/       env.ts (placeholders — see deployment runbook)
```

- **Auth**: `amazon-cognito-identity-js` directly (not full AWS Amplify) — this is a hand-authored
  CDK backend, not an Amplify-managed one, and direct SRP auth avoids fighting Amplify's CLI-managed
  config assumptions. Tokens are stored in `react-native-keychain`; the API client's token provider
  proactively refreshes the access token when it's within 60 seconds of expiring (one attempt — a
  failure signs the user out rather than retrying in a loop).
- **Health data**: `HealthDataSource` is a small interface (`isAvailable`, `requestPermissions`,
  `summarizeDay`) with an iOS implementation over `react-native-health` and an Android
  implementation over `react-native-health-connect` (the modern replacement for the standalone
  Samsung Health SDK — Samsung Health itself writes into Health Connect on recent devices). Both are
  written against the actual installed package type definitions, but **not exercised end-to-end** —
  this environment has no Xcode/Android Studio/simulator. Before relying on them: run `pod install`
  and set the HealthKit entitlement + `Info.plist` usage descriptions (iOS), and declare the Health
  Connect permissions in the Android manifest + verify the min SDK version (Android).

## Local dev & verification

Runnable without AWS credentials or a phone/simulator:

```sh
npm install                    # root — installs all workspaces
npm run typecheck              # builds shared, then tsc --noEmit in every package
npm test                       # jest in backend + mobile; infra has no unit tests (see below)
npm run synth -w packages/infra -- -c alertEmail=you@example.com   # cdk synth, both stacks
```

`infra` has no Jest tests (`jest --passWithNoTests`) — its correctness is verified by `cdk synth`
succeeding (catches bad IAM grants, missing required props, invalid schedule expressions) plus the
fact that its Lambda `entry` files are the same handler modules covered by `backend`'s unit tests.

**Not verified in this environment**: `cdk deploy` (creates real AWS resources), React Native native
builds (`pod install` / Gradle), live Cognito auth, SNS email-subscription confirmation. All of
these need real AWS credentials or native tooling this sandbox doesn't have.

## Deployment runbook

1. `cdk bootstrap` (once per AWS account/region), then:
   ```sh
   cd packages/infra
   npx cdk deploy --all -c alertEmail=you@example.com
   ```
   `alertEmail` is a required context value, deliberately not hardcoded — this repo is public, and
   an email baked into source would be published with it.
2. Confirm the SNS email subscriptions (reward notifications + cost kill-switch alerts) — AWS sends
   a confirmation email to `alertEmail` for each topic; until confirmed, notifications won't deliver.
3. Seed the activity catalog:
   ```sh
   ACTIVITY_CATALOG_TABLE_NAME=<AppStack output table name> \
     npx ts-node packages/backend/scripts/seedActivityCatalog.ts
   ```
   Re-run any time `activityCatalog.ts` changes — it overwrites by `activityId`, so this is how the
   catalog gets updated post-deploy too.
4. Generate the mobile app's config from stack outputs (`UserPoolId`, `UserPoolClientId`, `ApiUrl`)
   and fill in `packages/mobile/src/config/env.ts` (or wire up `react-native-config` — see the
   comment in that file).
5. (Optional, one-time, manual) Enable AWS Cost Anomaly Detection via Console/CLI.

## Deferred / Roadmap (v2+)

Not required for v1 — noted here so the seams are visible, not because they're half-built:

- Unify Whoop/Fitbit/Oura alongside Apple Health/Samsung Health.
- Analytics dashboard over the combined wearable data.
- An insights-and-feedback step driving a weekly goal.
- Nutrition/diet log.
- Community feature (streaks/leaderboards).
- Mobile push notifications (APNs/FCM) as a follow-on to v1's SNS-email milestone notifications.
- A SageMaker- or Bedrock-backed `RecommendationEngine`, swapped in at
  `getRecommendationEngine()` once there's enough labeled feedback to train on.
