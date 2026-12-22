const urlValue = process.env.TEST_DATABASE_URL;

if (!urlValue) {
  console.error("BLOCKED: TEST_DATABASE_URL is not configured.");
  console.error("PostgreSQL integration tests require an explicit isolated test database.");
  process.exit(2);
}

let parsed;
try {
  parsed = new URL(urlValue);
} catch {
  console.error("BLOCKED: TEST_DATABASE_URL is not a valid PostgreSQL connection URL.");
  process.exit(2);
}

if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:" ) {
  console.error("BLOCKED: TEST_DATABASE_URL must use a PostgreSQL connection protocol.");
  process.exit(2);
}

const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
const strictTestName = /^[a-z0-9]+(?:[_-][a-z0-9]+)*(?:[_-](test|integration|isolated)|(?:test|integration|isolated)[_-][a-z0-9]+)$/i;
if (!strictTestName.test(databaseName)) {
  console.error(`BLOCKED: TEST_DATABASE_URL database name "${databaseName}" does not identify an isolated test database.`);
  process.exit(2);
}

const productionUrl = process.env.DATABASE_URL;
if (productionUrl && urlValue === productionUrl) {
  console.error("BLOCKED: TEST_DATABASE_URL must differ from the production DATABASE_URL.");
  process.exit(2);
}

console.log(`PostgreSQL integration target verified: ${databaseName}`);

const { spawnSync } = await import("node:child_process");
const { fileURLToPath } = await import("node:url");
const vitestPath = new URL("../node_modules/vitest/vitest.mjs", import.meta.url);
const child = spawnSync(process.execPath, [fileURLToPath(vitestPath), "run", "src/features/items/infrastructure/prisma-item-repository.integration.test.ts"], {
  cwd: fileURLToPath(new URL("..", import.meta.url)),
  env: {
    ...process.env,
    DATABASE_URL: urlValue,
    DIRECT_URL: urlValue,
    TEST_DATABASE_URL: urlValue,
    OTHMAR_PRODUCTION_DATABASE_URL: process.env.DATABASE_URL || "",
    OTHMAR_TEST_LAUNCHER: "1",
  },
  stdio: "inherit",
});
process.exit(child.status ?? 2);
