import {
  assertSafeLocalDatabaseTarget,
  sameDatabaseTarget,
} from "./database-target-safety.mjs";

const OFFLINE_COMMANDS = new Set([
  "debug",
  "format",
  "generate",
  "help",
  "init",
  "telemetry",
  "validate",
  "version",
  "--help",
  "--version",
  "-h",
  "-v",
]);
const DATABASE_COMMANDS = new Set([
  "db",
  "deploy",
  "introspect",
  "migrate",
  "studio",
]);
const URL_FLAGS = new Set([
  "--from-url",
  "--shadow-database-url",
  "--to-url",
  "--url",
]);
const DATABASE_ENVIRONMENT_VARIABLES = [
  "DATABASE_URL",
  "DIRECT_URL",
  "TEST_DATABASE_URL",
  "SHADOW_DATABASE_URL",
];

function findCommand(argumentsList) {
  let index = 0;
  while (index < argumentsList.length) {
    const argument = argumentsList[index];
    if (argument === "--config") {
      index += 2;
    } else if (argument.startsWith("--config=") || argument === "--preview-feature") {
      index += 1;
    } else {
      return { command: argument, commandIndex: index };
    }
  }
  return { command: undefined, commandIndex: index };
}

function getFlagValues(argumentsList, flags) {
  const values = [];
  for (let index = 0; index < argumentsList.length; index += 1) {
    const argument = argumentsList[index];
    const equalsIndex = argument.indexOf("=");
    const flag = equalsIndex === -1 ? argument : argument.slice(0, equalsIndex);
    if (!flags.has(flag)) continue;

    const value = equalsIndex === -1 ? argumentsList[index + 1] : argument.slice(equalsIndex + 1);
    if (!value || value.startsWith("--")) {
      throw new Error(`[PRISMA_LOCAL_DATABASE_GUARD] ${flag} requires a database URL.`);
    }
    values.push({ name: flag, value });
    if (equalsIndex === -1) index += 1;
  }
  return values;
}

export function assertSafePrismaCliInvocation(argumentsList, environment = process.env) {
  if (argumentsList.some((argument) => argument === "--help" || argument === "-h")) return;

  const { command, commandIndex } = findCommand(argumentsList);
  if (!command) return;
  if (OFFLINE_COMMANDS.has(command)) return;
  if (command.startsWith("-")) {
    throw new Error(`[PRISMA_LOCAL_DATABASE_GUARD] Unsupported Prisma command option "${command}".`);
  }
  if (!DATABASE_COMMANDS.has(command)) {
    throw new Error(`[PRISMA_LOCAL_DATABASE_GUARD] Unsupported Prisma command "${command}".`);
  }

  const commandArguments = argumentsList.slice(commandIndex + 1);
  if (commandArguments.some((argument) => argument === "--schema" || argument.startsWith("--schema="))) {
    throw new Error("[PRISMA_LOCAL_DATABASE_GUARD] Database commands must use the repository Prisma schema.");
  }

  const targets = DATABASE_ENVIRONMENT_VARIABLES
    .filter((name) => environment[name])
    .map((name) => ({ name, value: environment[name] }));
  targets.push(...getFlagValues(commandArguments, URL_FLAGS));

  if (targets.length === 0) {
    throw new Error(
      "[PRISMA_LOCAL_DATABASE_GUARD] Set a local DATABASE_URL or provide a local URL flag.",
    );
  }

  const parsedTargets = targets.map(({ name, value }) => {
    try {
      return assertSafeLocalDatabaseTarget(value, name);
    } catch (error) {
      const message = error instanceof Error ? error.message : `${name} is not a safe local target.`;
      throw new Error(`[PRISMA_LOCAL_DATABASE_GUARD] ${message}`);
    }
  });
  if (parsedTargets.some((target) => !sameDatabaseTarget(parsedTargets[0], target))) {
    throw new Error(
      "[PRISMA_LOCAL_DATABASE_GUARD] Every database URL in one Prisma command must use the same local database.",
    );
  }
}
