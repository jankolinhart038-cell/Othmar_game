import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { assertSafeTestTarget } from "./database-target-safety.mjs";
import { loadEnvFile } from "./local-env.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const testEnvFile = `${root}\\.env.test.local`;

if (!process.env.TEST_DATABASE_URL && existsSync(testEnvFile)) {
  loadEnvFile(testEnvFile);
}

let testUrl;
try {
  testUrl = assertSafeTestTarget(process.env);
} catch (error) {
  console.error(`BLOCKED: ${error instanceof Error ? error.message : "Integration database validation failed."}`);
  process.exit(2);
}

console.log("Verified the isolated local integration database.");

const environment = {
  ...process.env,
  DATABASE_URL: testUrl,
  DIRECT_URL: testUrl,
  TEST_DATABASE_URL: testUrl,
  OTHMAR_TEST_LAUNCHER: "1",
};
const prismaCli = `${root}\\node_modules\\prisma\\build\\index.js`;
const migration = spawnSync(process.execPath, [prismaCli, "migrate", "deploy"], {
  cwd: root,
  env: environment,
  stdio: "inherit",
});

if (migration.error) {
  console.error("Could not start local integration-test migrations.");
  process.exit(1);
}
if (migration.status !== 0) {
  process.exit(migration.status ?? 1);
}

const vitestCli = `${root}\\node_modules\\vitest\\vitest.mjs`;
const tests = spawnSync(process.execPath, [
  vitestCli,
  "run",
  "--no-file-parallelism",
  "src/features/items/infrastructure/prisma-item-repository.integration.test.ts",
  "src/features/characters/application/character-appearance.integration.test.ts",
  "src/features/activities/application/activities.integration.test.ts",
  "src/features/combat/application/boss-service.integration.test.ts",
], {
  cwd: root,
  env: environment,
  stdio: "inherit",
});

if (tests.error) {
  console.error("Could not start the local integration tests.");
  process.exit(1);
}
process.exit(tests.status ?? 1);
