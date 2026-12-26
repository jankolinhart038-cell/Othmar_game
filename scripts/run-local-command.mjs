import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { assertSafeDevelopmentTarget } from "./database-target-safety.mjs";
import { loadEnvFile } from "./local-env.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const commandEntries = {
  next: "node_modules/next/dist/bin/next",
  prisma: "node_modules/prisma/build/index.js",
  tsx: "node_modules/tsx/dist/cli.mjs",
};

const [commandName, ...args] = process.argv.slice(2);
const entry = commandEntries[commandName];

if (!entry || args.length === 0) {
  console.error("Usage: run-local-command.mjs <next|prisma|tsx> <arguments...>");
  process.exit(2);
}

try {
  if (!process.env.DATABASE_URL || !process.env.DIRECT_URL) {
    loadEnvFile(`${root}\\.env.local`);
  }
  assertSafeDevelopmentTarget(process.env);
} catch (error) {
  console.error(`BLOCKED: ${error instanceof Error ? error.message : "Local database validation failed."}`);
  process.exit(2);
}

const executable = `${root}\\${entry.replaceAll("/", "\\")}`;
if (!existsSync(executable)) {
  console.error(`Cannot find the local ${commandName} executable.`);
  process.exit(2);
}

const result = spawnSync(process.execPath, [executable, ...args], {
  cwd: root,
  env: process.env,
  stdio: "inherit",
});

if (result.error) {
  console.error(`Could not start the local ${commandName} command.`);
  process.exit(1);
}

process.exit(result.status ?? 1);
