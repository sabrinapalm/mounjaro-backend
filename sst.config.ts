/// <reference path="./.sst/platform/config.d.ts" />

const REGION = "eu-north-1";
const LAMBDA_RUNTIME = "nodejs22.x" as const;

const LIMITS = {
  api: {
    rate: 2,
    burst: 10,
  },
  lambda: {
    timeout: "10 seconds",
    logRetention: "1 week",
  },
  dynamodb: {
    maxReadRequestUnits: 50,
    maxWriteRequestUnits: 10,
  },
} as const;

const ROUTES = [
  ["POST /shots", "createShot"],
  ["GET /shots", "listShots"],
  ["DELETE /shots/{id}", "deleteShot"],

  ["POST /weights", "createWeight"],
  ["GET /weights", "listWeights"],
  ["DELETE /weights/{id}", "deleteWeight"],

  ["GET /profile", "getProfile"],
  ["PUT /profile", "updateProfile"],
  ["PATCH /profile/goal-weight", "updateGoalWeight"],

  ["POST /check-ins", "createCheckIn"],
  ["GET /check-ins", "listCheckIns"],
  ["DELETE /check-ins/{id}", "deleteCheckIn"],
] as const;

export default $config({
  app() {
    return {
      name: "mounjaro-api",
      removal: "retain",
      protect: true,
      home: "aws",
      providers: {
        aws: {
          region: REGION,
        },
      },
    };
  },

  async run() {
    // Authentication
    const userPool = new sst.aws.CognitoUserPool("UserPool", {
      usernames: ["email"],

      transform: {
        userPool: (args) => {
          args.adminCreateUserConfig = {
            allowAdminCreateUserOnly: true,
          };
        },
      },
    });

    const userPoolClient = userPool.addClient("UserPoolClient");

    // Database
    const healthTable = new sst.aws.Dynamo("HealthTable", {
      fields: {
        userId: "string",
        recordKey: "string",
      },

      primaryIndex: {
        hashKey: "userId",
        rangeKey: "recordKey",
      },

      transform: {
        table: (args) => {
          args.deletionProtectionEnabled = true;

          args.onDemandThroughput = {
            maxReadRequestUnits: LIMITS.dynamodb.maxReadRequestUnits,
            maxWriteRequestUnits: LIMITS.dynamodb.maxWriteRequestUnits,
          };
        },
      },
    });

    // HTTP API
    const api = new sst.aws.ApiGatewayV2("Api", {
      cors: {
        allowOrigins: ["http://localhost:5173", "https://mounjaro-tracksy.vercel.app"],

        allowMethods: ["GET", "POST", "DELETE", "OPTIONS", "PUT", "PATCH"],

        allowHeaders: ["content-type", "authorization"],
      },

      accessLog: {
        retention: LIMITS.lambda.logRetention,
      },

      transform: {
        stage: (args) => {
          args.defaultRouteSettings = {
            throttlingRateLimit: LIMITS.api.rate,
            throttlingBurstLimit: LIMITS.api.burst,
          };
        },
      },
    });

    // JWT authorization
    const authorizer = api.addAuthorizer({
      name: "CognitoAuthorizer",

      jwt: {
        issuer: $interpolate`https://cognito-idp.${REGION}.amazonaws.com/${userPool.id}`,
        audiences: [userPoolClient.id],
      },
    });

    // Shared Lambda configuration
    const functionDefaults = {
      runtime: LAMBDA_RUNTIME,
      timeout: LIMITS.lambda.timeout,

      logging: {
        retention: LIMITS.lambda.logRetention,
      },

      link: [healthTable],

      environment: {
        HEALTH_TABLE_NAME: healthTable.name,
      },
    };

    // Shared authorization configuration
    const authOptions = {
      auth: {
        jwt: {
          authorizer: authorizer.id,
        },
      },
    };

    // Register authenticated routes
    for (const [route, handler] of ROUTES) {
      api.route(
        route,
        {
          ...functionDefaults,
          handler: `src/functions/${handler}.handler`,
        },
        authOptions,
      );
    }

    return {
      apiUrl: api.url,
      userPoolId: userPool.id,
      userPoolClientId: userPoolClient.id,
      lambdaRuntime: LAMBDA_RUNTIME,
    };
  },
});
