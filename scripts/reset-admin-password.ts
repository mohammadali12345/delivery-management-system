// For a Super Admin who is locked out and has no other Super Admin to reset them.
// Run on the server itself (it needs direct database access):
//
//   npm run reset-admin-password -- --email owner@company.com
//
// Prints a temporary password once, signs the account out everywhere and makes them
// choose their own at the next sign-in. Everyone else is reset from Employees.
import "dotenv/config";
import { randomInt, randomUUID } from "node:crypto";
import pg from "pg";
import { hashPassword } from "../src/server/auth/password";

const i = process.argv.indexOf("--email");
const email = i > -1 ? process.argv[i + 1]?.trim().toLowerCase() : undefined;
if (!email) {
  console.error("Usage: npm run reset-admin-password -- --email owner@company.com");
  process.exit(1);
}
const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
const password = Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("")).join("-");

const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
try {
  await c.query("BEGIN");
  const { rows } = await c.query(
    `UPDATE users SET "passwordHash" = $1, "mustChangePassword" = true, "updatedAt" = now() WHERE email = $2 AND role = 'SUPER_ADMIN' AND "isActive" RETURNING id`,
    [await hashPassword(password), email],
  );
  if (!rows[0]) {
    await c.query("ROLLBACK");
    console.error(`No active Super Admin with the email ${email}.`);
    process.exitCode = 1;
  } else {
    await c.query(`DELETE FROM sessions WHERE "userId" = $1`, [rows[0].id]);
    await c.query(`INSERT INTO audit_logs (id, action, "entityType", "entityId", after) VALUES ($1, 'user.password_reset', 'User', $2, '{"via":"server command"}')`, [`aud_${randomUUID()}`, rows[0].id]);
    await c.query("COMMIT");
    console.log(`Temporary password for ${email}: ${password}\nIt must be changed at the next sign-in.`);
  }
} finally {
  await c.end();
}
