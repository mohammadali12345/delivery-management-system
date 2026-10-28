// `npm run dev`: starts the embedded PostgreSQL (unless something already listens on
// its port) and then the Next.js dev server. Ctrl+C stops both.
import { spawn } from "node:child_process";
import { startPg } from "./pg.mjs";

const pg = await startPg({ databases: ["delivery", "delivery_test"] });
console.log(pg ? "✔ Embedded PostgreSQL started" : "• PostgreSQL already running — reusing it");

const next = spawn("npx", ["next", "dev", ...process.argv.slice(2)], { stdio: "inherit", shell: true });

let stopping = false;
async function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  if (!next.killed) next.kill();
  if (pg) await pg.stop().catch(() => {});
  process.exit(code);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
next.on("exit", (code) => shutdown(code ?? 0));
