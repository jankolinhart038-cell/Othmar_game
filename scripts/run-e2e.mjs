import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { assertSafeTestTarget } from "./database-target-safety.mjs";
import { loadEnvFile } from "./local-env.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const testEnvFile = `${root}\\.env.test.local`;
const prismaCli = `${root}\\node_modules\\prisma\\build\\index.js`;
const playwrightCli = `${root}\\node_modules\\@playwright\\test\\cli.js`;
const tsxCli = `${root}\\node_modules\\tsx\\dist\\cli.mjs`;
const nextCli = `${root}\\node_modules\\next\\dist\\bin\\next`;

if (!process.env.TEST_DATABASE_URL && existsSync(testEnvFile)) {
  loadEnvFile(testEnvFile);
}

let testUrl;
try {
  testUrl = assertSafeTestTarget(process.env);
} catch (error) {
  console.error(`BLOCKED: ${error instanceof Error ? error.message : "Playwright database validation failed."}`);
  process.exit(2);
}

const environment = {
  ...process.env,
  DATABASE_URL: testUrl,
  DIRECT_URL: testUrl,
  TEST_DATABASE_URL: testUrl,
  OTHMAR_TEST_LAUNCHER: "1",
};

for (const executable of [prismaCli, playwrightCli, tsxCli, nextCli]) {
  if (!existsSync(executable)) {
    console.error("A local test executable is unavailable.");
    process.exit(2);
  }
}

const migration = spawnSync(process.execPath, [prismaCli, "migrate", "deploy"], {
  cwd: root,
  env: environment,
  stdio: "inherit",
});
if (migration.error) {
  console.error("Could not start local Playwright test migrations.");
  process.exit(1);
}
if (migration.status !== 0) process.exit(migration.status ?? 1);

const seed = spawnSync(process.execPath, [tsxCli, "prisma/seed.ts"], {
  cwd: root,
  env: environment,
  stdio: "inherit",
});
if (seed.error) {
  console.error("Could not start local Playwright seed data.");
  process.exit(1);
}
if (seed.status !== 0) process.exit(seed.status ?? 1);

const build = spawnSync(process.execPath, [nextCli, "build"], {
  cwd: root,
  env: environment,
  stdio: "inherit",
});
if (build.error) {
  console.error("Could not start the isolated Playwright application build.");
  process.exit(1);
}
if (build.status !== 0) process.exit(build.status ?? 1);

const tests = spawnSync(process.execPath, [playwrightCli, "test"], {
  cwd: root,
  env: environment,
  stdio: "inherit",
});
if (tests.error) {
  console.error("Could not start local Playwright tests.");
  process.exit(1);
}
process.exit(tests.status ?? 1);
