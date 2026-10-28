import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // `prisma generate` doesn't need a database; migrate/seed do. Run `npm run setup` first.
    url: process.env.DATABASE_URL ?? "postgresql://missing-env-run-npm-run-setup@127.0.0.1:1/none",
  },
});
