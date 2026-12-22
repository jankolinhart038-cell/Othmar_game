export type TestDatabaseEnvironment = {
  DATABASE_URL?: string;
  TEST_DATABASE_URL?: string;
  OTHMAR_PRODUCTION_DATABASE_URL?: string;
};

export function assertSafeIntegrationDatabaseEnvironment(environment: TestDatabaseEnvironment) {
  const testUrl = environment.TEST_DATABASE_URL;
  const databaseUrl = environment.DATABASE_URL;

  if (!testUrl) throw new Error("TEST_DATABASE_URL is required.");
  if (!databaseUrl) throw new Error("DATABASE_URL is required during integration tests.");
  if (databaseUrl !== testUrl) {
    throw new Error("DATABASE_URL must exactly equal TEST_DATABASE_URL during integration tests.");
  }
  if (environment.OTHMAR_PRODUCTION_DATABASE_URL
    && testUrl === environment.OTHMAR_PRODUCTION_DATABASE_URL) {
    throw new Error("TEST_DATABASE_URL must differ from the original production database.");
  }

  let parsed: URL;
  try {
    parsed = new URL(testUrl);
  } catch {
    throw new Error("TEST_DATABASE_URL is invalid.");
  }
  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    throw new Error("TEST_DATABASE_URL must use a PostgreSQL protocol.");
  }

  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  const strictTestName = /^[a-z0-9]+(?:[_-][a-z0-9]+)*(?:[_-](test|integration|isolated)|(?:test|integration|isolated)[_-][a-z0-9]+)$/i;
  if (!strictTestName.test(databaseName)) {
    throw new Error("TEST_DATABASE_URL must point to an isolated test database.");
  }
  return testUrl;
}
