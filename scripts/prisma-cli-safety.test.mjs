import { describe, expect, it } from "vitest";
import { assertSafePrismaCliInvocation } from "./prisma-cli-safety.mjs";

const developmentUrl = "postgresql://local:secret@127.0.0.1:5433/othmar_dev?schema=public";
const testUrl = "postgresql://local:secret@127.0.0.1:5433/othmar_test?schema=public";
const remoteUrl = "postgresql://local:secret@db.example.invalid:5432/othmar";

describe("direct Prisma CLI database safety", () => {
  it.each([
    ["migrate", "deploy"],
    ["migrate", "reset", "--force"],
    ["db", "push"],
    ["db", "execute", "--url", developmentUrl, "--stdin"],
  ])("allows %s %s with a local target", (...args) => {
    expect(() => assertSafePrismaCliInvocation(args, {
      DATABASE_URL: developmentUrl,
      DIRECT_URL: developmentUrl,
    })).not.toThrow();
  });

  it.each([
    ["migrate", "deploy"],
    ["migrate", "reset", "--force"],
    ["db", "push"],
    ["db", "execute", "--stdin"],
  ])("rejects remote targets for %s %s", (...args) => {
    expect(() => assertSafePrismaCliInvocation(args, {
      DATABASE_URL: remoteUrl,
      DIRECT_URL: remoteUrl,
    })).toThrow("isolated local PostgreSQL cluster");
  });

  it("rejects remote URL flags even when the environment targets a local database", () => {
    expect(() => assertSafePrismaCliInvocation(
      ["db", "execute", "--url", remoteUrl, "--stdin"],
      { DATABASE_URL: developmentUrl, DIRECT_URL: developmentUrl },
    )).toThrow("isolated local PostgreSQL cluster");
    expect(() => assertSafePrismaCliInvocation(
      ["migrate", "diff", "--from-url", developmentUrl, "--to-url", remoteUrl],
      { DATABASE_URL: developmentUrl, DIRECT_URL: developmentUrl },
    )).toThrow("isolated local PostgreSQL cluster");
  });

  it("rejects mismatched database URLs and custom schemas", () => {
    expect(() => assertSafePrismaCliInvocation(["migrate", "deploy"], {
      DATABASE_URL: developmentUrl,
      DIRECT_URL: testUrl,
    })).toThrow("same local database");
    expect(() => assertSafePrismaCliInvocation(
      ["db", "push", "--schema", "other.prisma"],
      { DATABASE_URL: developmentUrl, DIRECT_URL: developmentUrl },
    )).toThrow("repository Prisma schema");
  });

  it("rejects connection-routing overrides in an otherwise local URL", () => {
    expect(() => assertSafePrismaCliInvocation(["db", "push"], {
      DATABASE_URL: `${developmentUrl}&host=db.example.invalid`,
      DIRECT_URL: `${developmentUrl}&host=db.example.invalid`,
    })).toThrow("connection-routing overrides");
  });

  it("leaves offline commands available without database URLs", () => {
    expect(() => assertSafePrismaCliInvocation(["generate"], {})).not.toThrow();
    expect(() => assertSafePrismaCliInvocation(["validate"], {})).not.toThrow();
  });
});
