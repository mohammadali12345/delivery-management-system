// Prepares a clean test database (delivery_test) with all migrations applied.
// Starts the embedded PostgreSQL if nothing is listening on its port.
import { execSync } from "node:child_process";
import pg from "pg";

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL missing — run `npm run setup`.");
  if (!/@(127\.0\.0\.1|localhost)[:/]/.test(url) || !url.includes("_test")) {
    throw new Error("Refusing to run tests against a non-local or non-test database.");
  }

  // @ts-expect-error — plain .mjs helper shared with the dev scripts
  const { startPg } = await import("../scripts/pg.mjs");
  const server = await startPg({ databases: ["delivery", "delivery_test"] });

  const client = new pg.Client({ connectionString: url.replace(/\?.*$/, "") });
  await client.connect();
  await client.query("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;");
  await client.end();

  execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: url } });

  return async () => {
    if (server) await server.stop();
  };
}
