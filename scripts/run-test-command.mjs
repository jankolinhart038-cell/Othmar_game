import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { assertSafeTestTarget } from "./database-target-safety.mjs";
import { loadEnvFile } from "./local-env.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const testEnvFile = `${root}\\.env.test.local`;
const [commandName, ...args] = process.argv.slice(2);
const nextCli = `${root}\\node_modules\\next\\dist\\bin\\next`;

if (commandName !== "next" || args[0] !== "start") {
  console.error("Usage: run-test-command.mjs next start");
  process.exit(2);
}

if (!process.env.TEST_DATABASE_URL && existsSync(testEnvFile)) {
  loadEnvFile(testEnvFile);
}

let testUrl;
try {
  testUrl = assertSafeTestTarget(process.env);
} catch (error) {
  console.error(`BLOCKED: ${error instanceof Error ? error.message : "Test database validation failed."}`);
  process.exit(2);
}

if (!existsSync(nextCli)) {
  console.error("Cannot find the local Next.js executable.");
  process.exit(2);
}

const child = spawn(process.execPath, [nextCli, ...args], {
  cwd: root,
  env: {
    ...process.env,
    DATABASE_URL: testUrl,
    DIRECT_URL: testUrl,
    TEST_DATABASE_URL: testUrl,
    OTHMAR_TEST_LAUNCHER: "1",
  },
  stdio: "inherit",
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("error", () => {
  console.error("Could not start the local Next.js test server.");
  process.exitCode = 1;
});
child.on("exit", (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
