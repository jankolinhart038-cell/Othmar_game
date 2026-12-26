import { config } from "dotenv";

export function loadEnvFile(path, environment = process.env) {
  const result = config({
    path,
    processEnv: environment,
    quiet: true,
  });

  if (result.error) {
    throw result.error;
  }
}
