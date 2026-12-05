import { createAppServer } from "./app.mjs";

const port = Number.parseInt(process.env.API_PORT ?? "8787", 10);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("API_PORT must be a valid TCP port.");
}

const server = createAppServer();
server.listen(port, "0.0.0.0", () => {
  process.stdout.write(`Elrazi E-Exam API scaffold listening on port ${port}\n`);
});

const shutdown = () => server.close(() => process.exit(0));
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
