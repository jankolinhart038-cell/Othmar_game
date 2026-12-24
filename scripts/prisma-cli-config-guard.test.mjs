import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const prismaCli = `${root}\\node_modules\\prisma\\build\\index.js`;
const remoteUrl = "postgresql://guard:must-not-be-logged@db.example.invalid:5432/othmar";

describe("Prisma CLI config guard", () => {
  it.each([
    ["migrate", "deploy"],
    ["migrate", "reset", "--force"],
    ["db", "push"],
    ["db", "execute", "--url", remoteUrl, "--stdin"],
  ])("blocks direct %s %s before attempting a remote connection", (...argumentsList) => {
    const result = spawnSync(
      process.execPath,
      [prismaCli, ...argumentsList],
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
    expect(result.status).not.toBe(0);
    expect(output).toContain("[PRISMA_LOCAL_DATABASE_GUARD]");
    expect(output).not.toContain("must-not-be-logged");
  });
});
