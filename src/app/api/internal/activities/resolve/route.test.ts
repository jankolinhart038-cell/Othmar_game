import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

describe("scheduled activity resolver authorization", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects requests without the configured cron bearer token", async () => {
    vi.stubEnv("CRON_SECRET", "local-test-secret");
    const response = await GET(new Request("http://localhost/api/internal/activities/resolve"));
    expect(response.status).toBe(401);
  });

  it("rejects requests with an incorrect cron bearer token", async () => {
    vi.stubEnv("CRON_SECRET", "local-test-secret");
    const response = await GET(new Request("http://localhost/api/internal/activities/resolve", {
      headers: { authorization: "Bearer incorrect-token" },
    }));
    expect(response.status).toBe(401);
  });

  it("does not enable scheduled processing when the secret is missing", async () => {
    vi.stubEnv("CRON_SECRET", "");
    const response = await GET(new Request("http://localhost/api/internal/activities/resolve", {
      headers: { authorization: "Bearer anything" },
    }));
    expect(response.status).toBe(503);
  });
});
