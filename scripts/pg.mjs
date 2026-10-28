// Project-local PostgreSQL for development, via the `embedded-postgres` npm package.
// Binaries live in node_modules; data lives in ./.data/pg. Nothing is installed system-wide.
import EmbeddedPostgres from "embedded-postgres";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import "dotenv/config";

export const PG_DIR = path.resolve(".data/pg");

export function pgConfig() {
  const port = Number(process.env.EMBEDDED_PG_PORT ?? 5433);
  const user = process.env.EMBEDDED_PG_USER ?? "delivery";
  const password = process.env.EMBEDDED_PG_PASSWORD;
  if (!password) throw new Error("EMBEDDED_PG_PASSWORD missing — run `npm run setup` first.");
  return { port, user, password };
}

export function isPortOpen(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    socket.once("connect", () => { socket.end(); resolve(true); });
    socket.once("error", () => resolve(false));
  });
}

/** Stops a running embedded server via pg_ctl (works even if the starting process died). */
export function stopPgByDir() {
  if (!fs.existsSync(path.join(PG_DIR, "postmaster.pid"))) return false;
  const platform = process.platform === "win32" ? "windows" : process.platform;
  const exe = process.platform === "win32" ? "pg_ctl.exe" : "pg_ctl";
  const bin = path.resolve("node_modules/@embedded-postgres", `${platform}-${process.arch}`, "native/bin", exe);
  execFileSync(bin, ["stop", "-D", PG_DIR, "-m", "fast"], { stdio: "inherit" });
  return true;
}

/** Starts the embedded server (initialising it on first run). Returns null if already running. */
export async function startPg({ databases = [] } = {}) {
  const { port, user, password } = pgConfig();
  if (await isPortOpen(port)) return null;

  const pg = new EmbeddedPostgres({
    databaseDir: PG_DIR,
    user,
    password,
    port,
    persistent: true,
    // UTF-8 is mandatory (Arabic text); Windows would otherwise default to WIN1252.
    initdbFlags: ["--encoding=UTF8", "--locale=C", "--auth=scram-sha-256"],
    onLog: () => {},
  });
  const fresh = !fs.existsSync(path.join(PG_DIR, "PG_VERSION"));
  if (fresh) await pg.initialise();
  await pg.start();
  for (const db of databases) {
    try {
      await pg.createDatabase(db);
    } catch (e) {
      if (!String(e?.message ?? e).includes("already exists")) throw e;
    }
  }
  return pg;
}
