export type TestDatabaseEnvironment = {
  DATABASE_URL?: string;
  DIRECT_URL?: string;
  TEST_DATABASE_URL?: string;
  OTHMAR_PRODUCTION_DATABASE_URL?: string;
};

function getTarget(value: string) {
  const parsed = new URL(value);
  return {
    protocol: parsed.protocol,
    host: parsed.hostname.toLowerCase(),
    port: parsed.port,
    database: decodeURIComponent(parsed.pathname.replace(/^\/+/, "")),
  };
}

export function assertSafeIntegrationDatabaseEnvironment(environment: TestDatabaseEnvironment) {
  const testUrl = environment.TEST_DATABASE_URL;
  const databaseUrl = environment.DATABASE_URL;

  if (!testUrl) throw new Error("TEST_DATABASE_URL is required.");
  if (!databaseUrl) throw new Error("DATABASE_URL is required during integration tests.");
  if (databaseUrl !== testUrl) {
    throw new Error("DATABASE_URL must exactly equal TEST_DATABASE_URL during integration tests.");
  }
  if (environment.DIRECT_URL && environment.DIRECT_URL !== testUrl) {
    throw new Error("DIRECT_URL must exactly equal TEST_DATABASE_URL during integration tests.");
  }
  if (environment.OTHMAR_PRODUCTION_DATABASE_URL
    && isSameTarget(testUrl, environment.OTHMAR_PRODUCTION_DATABASE_URL)) {
    throw new Error("TEST_DATABASE_URL must differ from the original production database.");
  }

  let target: ReturnType<typeof getTarget>;
  try {
    target = getTarget(testUrl);
  } catch {
    throw new Error("TEST_DATABASE_URL is invalid.");
  }
  if (target.protocol !== "postgresql:" && target.protocol !== "postgres:") {
    throw new Error("TEST_DATABASE_URL must use a PostgreSQL protocol.");
  }
  if (target.host !== "127.0.0.1" || target.port !== "5433" || target.database !== "othmar_test") {
    throw new Error("TEST_DATABASE_URL must target the isolated local othmar_test database.");
  }
  return testUrl;
}

function isSameTarget(left: string, right: string) {
  try {
    const leftTarget = getTarget(left);
    const rightTarget = getTarget(right);
    return leftTarget.host === rightTarget.host
      && leftTarget.port === rightTarget.port
      && leftTarget.database === rightTarget.database;
  } catch {
    return false;
  }
}
