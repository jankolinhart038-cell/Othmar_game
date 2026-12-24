import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const runner = `${root}\\scripts\\run-local-command.mjs`;

describe("local Next command guard", () => {
  it("rejects inherited remote database URLs before starting Next", () => {
    const remoteUrl = "postgresql://guard:must-not-be-logged@db.example.invalid:5432/othmar";
    const result = spawnSync(
      process.execPath,
      [runner, "next", "start"],
      {
        cwd: root,
        env: {
          ...process.env,
          DATABASE_URL: remoteUrl,
          DIRECT_URL: remoteUrl,
        },
        encoding: "utf8",
        timeout: 10000,
      },
    );
    const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(2);
    expect(output).toContain("BLOCKED:");
    expect(output).not.toContain("must-not-be-logged");
  });
});
