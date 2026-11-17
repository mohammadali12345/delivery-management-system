// Creates the first Super Admin on a fresh (production) database — the demo seed
// must never run there.
//
//   npm run create-admin -- --email owner@company.com --name "Full Name"
//
// The password is read from the ADMIN_PASSWORD environment variable, or typed at
// the prompt (it is not echoed). Refuses to run when a Super Admin already exists;
// further users are created from Employees in the application.
import "dotenv/config";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import pg from "pg";
import { hashPassword } from "../src/server/auth/password";

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function promptHidden(question: string): Promise<string> {
  let muted = false;
  const out = new Writable({ write: (chunk, _enc, cb) => { if (!muted) process.stdout.write(chunk); cb(); } });
  const rl = createInterface({ input: process.stdin, output: out, terminal: true });
  return new Promise((resolve) => {
    rl.question(question, (answer) => { rl.close(); process.stdout.write("\n"); resolve(answer); });
    muted = true;
  });
}

const email = arg("email")?.trim().toLowerCase();
const name = arg("name")?.trim();
if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !name || name.length < 2) {
  console.error('Usage: npm run create-admin -- --email owner@company.com --name "Full Name"');
  process.exit(1);
}
const password = process.env.ADMIN_PASSWORD ?? (await promptHidden("Password (at least 12 characters): "));
if (password.length < 12) {
  console.error("The password must have at least 12 characters.");
  process.exit(1);
}

const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
try {
  const { rows } = await c.query(`SELECT count(*)::int AS n FROM users WHERE role = 'SUPER_ADMIN' AND "isActive"`);
  if (rows[0].n > 0) {
    console.error("A Super Admin already exists. Create further users from Employees in the application.");
    process.exit(1);
  }
  const id = `adm_${Date.now().toString(36)}`;
  await c.query(
    `INSERT INTO users (id, name, email, "passwordHash", role, "updatedAt") VALUES ($1, $2, $3, $4, 'SUPER_ADMIN', now())`,
    [id, name, email, await hashPassword(password)],
  );
  await c.query(`INSERT INTO audit_logs (id, action, "entityType", "entityId", after) VALUES ($1, 'user.bootstrap_admin', 'User', $2, $3)`, [
    `aud_${Date.now().toString(36)}`, id, JSON.stringify({ email, name }),
  ]);
  console.log(`✔ Super Admin ${email} created. Sign in and add the other users from Employees.`);
} finally {
  await c.end();
}
