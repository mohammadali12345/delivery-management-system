// `npm run db:start` — run the embedded PostgreSQL in the foreground (Ctrl+C stops it).
// `npm run db:stop`  — stop it, even if the process that started it is gone.
import { startPg, stopPgByDir, pgConfig } from "./pg.mjs";

const cmd = process.argv[2] ?? "start";
if (cmd === "stop") {
  console.log(stopPgByDir() ? "✔ Embedded PostgreSQL stopped" : "• Embedded PostgreSQL is not running");
  process.exit(0);
}

const pg = await startPg({ databases: ["delivery", "delivery_test"] });
if (!pg) {
  console.log(`PostgreSQL is already listening on port ${pgConfig().port}.`);
  process.exit(0);
}
console.log(`✔ Embedded PostgreSQL running on 127.0.0.1:${pgConfig().port} — Ctrl+C to stop`);
const stop = async () => { await pg.stop().catch(() => {}); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
setInterval(() => {}, 1 << 30);
