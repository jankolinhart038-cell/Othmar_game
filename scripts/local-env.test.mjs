import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadEnvFile } from "./local-env.mjs";

describe("local environment loader", () => {
  it("loads values without overriding inherited environment variables", () => {
    const directory = mkdtempSync(join(tmpdir(), "othmar-env-"));
    const path = join(directory, ".env.local");
    const environment = { EXISTING_VALUE: "from-shell" };
    writeFileSync(path, "LOADED_VALUE=from-file\nEXISTING_VALUE=from-file\n");

    try {
      loadEnvFile(path, environment);

      expect(environment).toEqual({
        LOADED_VALUE: "from-file",
        EXISTING_VALUE: "from-shell",
      });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
