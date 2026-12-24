const LOCAL_HOST = "127.0.0.1";
const LOCAL_PORT = "5433";
const LOCAL_DATABASES = new Set(["othmar_dev", "othmar_test"]);
const ROUTING_PARAMETERS = new Set([
  "dbname",
  "host",
  "hostaddr",
  "load_balance_hosts",
  "port",
  "service",
  "target_session_attrs",
]);

function parseTarget(value, variableName) {
  if (!value) {
    throw new Error(`${variableName} is required.`);
  }

  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${variableName} must be a valid PostgreSQL URL.`);
  }

  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error(`${variableName} must use PostgreSQL.`);
  }

  for (const parameter of url.searchParams.keys()) {
    if (ROUTING_PARAMETERS.has(parameter.toLowerCase())) {
      throw new Error(`${variableName} must not contain connection-routing overrides.`);
    }
  }

  return {
    host: url.hostname.toLowerCase(),
    port: url.port,
    database: decodeURIComponent(url.pathname.replace(/^\/+/, "")),
  };
}

export function assertSafeLocalDatabaseTarget(value, variableName) {
  const target = parseTarget(value, variableName);
  if (
    target.host !== LOCAL_HOST
    || target.port !== LOCAL_PORT
    || !LOCAL_DATABASES.has(target.database)
  ) {
    throw new Error(
      `${variableName} must target othmar_dev or othmar_test on the isolated local PostgreSQL cluster.`,
    );
  }
  return target;
}

function assertLocalTarget(value, variableName, databaseName) {
  const target = assertSafeLocalDatabaseTarget(value, variableName);
  if (target.database !== databaseName) {
    throw new Error(`${variableName} must target ${databaseName}.`);
  }
  return target;
}

export function sameDatabaseTarget(left, right) {
  return left.host === right.host
    && left.port === right.port
    && left.database === right.database;
}

export function assertSafeDevelopmentTarget(environment = process.env) {
  const databaseTarget = assertLocalTarget(
    environment.DATABASE_URL,
    "DATABASE_URL",
    "othmar_dev",
  );
  const directTarget = assertLocalTarget(
    environment.DIRECT_URL,
    "DIRECT_URL",
    "othmar_dev",
  );

  if (!sameDatabaseTarget(databaseTarget, directTarget)) {
    throw new Error("DATABASE_URL and DIRECT_URL must target the same local development database.");
  }
}

export function assertSafeTestTarget(environment = process.env) {
  const testTarget = assertLocalTarget(
    environment.TEST_DATABASE_URL,
    "TEST_DATABASE_URL",
    "othmar_test",
  );

  for (const variableName of ["DATABASE_URL", "DIRECT_URL"]) {
    const value = environment[variableName];
    if (value && value !== environment.TEST_DATABASE_URL) {
      throw new Error(`${variableName} must be unset or exactly match TEST_DATABASE_URL for integration tests.`);
    }
  }

  const productionUrl = environment.OTHMAR_PRODUCTION_DATABASE_URL;
  if (productionUrl) {
    const productionTarget = parseTarget(productionUrl, "OTHMAR_PRODUCTION_DATABASE_URL");
    if (sameDatabaseTarget(testTarget, productionTarget)) {
      throw new Error("TEST_DATABASE_URL must differ from the production database.");
    }
  }

  return environment.TEST_DATABASE_URL;
}
