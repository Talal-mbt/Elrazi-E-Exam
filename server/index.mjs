import { createAppServer } from "./app.mjs";
import { createDatabasePool } from "./db/pool.mjs";

const port = Number.parseInt(process.env.API_PORT ?? "8787", 10);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("API_PORT must be a valid TCP port.");
}

const databasePool = process.env.DATABASE_URL ? createDatabasePool() : null;
const server = createAppServer({ databasePool });
server.listen(port, "0.0.0.0", () => {
  process.stdout.write(`Elrazi E-Exam API health scaffold listening on port ${port}\n`);
});

const shutdown = () => server.close(async () => {
  await databasePool?.end();
  process.exit(0);
});
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
