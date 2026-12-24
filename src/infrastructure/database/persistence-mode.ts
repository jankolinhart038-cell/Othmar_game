export type PersistenceEnvironment = {
  NODE_ENV?: string;
  AUTH_MODE?: string;
  DATABASE_URL?: string;
};

export function usesDemoPersistence(environment: PersistenceEnvironment = process.env) {
  return environment.NODE_ENV !== "production"
    && (environment.AUTH_MODE === "memory" || !environment.DATABASE_URL);
}
