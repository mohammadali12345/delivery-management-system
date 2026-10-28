// One-time local setup: creates .env with random secrets (if missing), starts the
// embedded PostgreSQL, applies migrations and seeds development data.
import { randomBytes } from "node:crypto";
import { execSync } from "node:child_process";
import fs from "node:fs";

const secret = (n = 18) => randomBytes(n).toString("base64url");

if (!fs.existsSync(".env")) {
  const pgPassword = secret();
  const env = fs
    .readFileSync(".env.example", "utf8")
    .replace(/EMBEDDED_PG_PASSWORD=CHANGE_ME/, `EMBEDDED_PG_PASSWORD=${pgPassword}`)
    .replaceAll("delivery:CHANGE_ME@", `delivery:${pgPassword}@`)
    .replace(/SEED_DEV_PASSWORD=CHANGE_ME/, `SEED_DEV_PASSWORD=${secret(9)}`);
  fs.writeFileSync(".env", env);
  console.log("✔ Created .env with generated local secrets");
} else {
  console.log("• .env already exists — keeping it");
}

const { startPg } = await import("./pg.mjs");
const pg = await startPg({ databases: ["delivery", "delivery_test"] });
console.log(pg ? "✔ Embedded PostgreSQL started" : "• PostgreSQL already running");

try {
  execSync("npx prisma migrate deploy", { stdio: "inherit" });
  execSync("npx tsx prisma/seed.ts", { stdio: "inherit" });
} finally {
  if (pg) await pg.stop();
}
console.log("\n✔ Setup complete. Start the app with:  npm run dev");
