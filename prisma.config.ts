import { defineConfig } from "prisma/config";
import { assertSafePrismaCliInvocation } from "./scripts/prisma-cli-safety.mjs";

assertSafePrismaCliInvocation(process.argv.slice(2), process.env);

export default defineConfig({
  schema: "prisma/schema.prisma",
});
