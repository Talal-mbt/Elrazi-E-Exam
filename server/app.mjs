import { createServer as createHttpServer } from "node:http";

const json = (response, status, payload) => {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer"
  });
  response.end(JSON.stringify(payload));
};

export function createAppServer({ env = process.env, attemptRouteHandler = null } = {}) {
  return createHttpServer(async (request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    if (path.startsWith("/v1/") && attemptRouteHandler) {
      const handled = await attemptRouteHandler(request, response);
      if (handled) return;
    }

    if (request.method !== "GET") {
      response.setHeader("allow", "GET");
      return json(response, 405, { error: "method_not_allowed" });
    }

    if (path === "/health/live") {
      return json(response, 200, {
        status: "ok",
        service: "elrazi-e-exam-api",
        mode: "scaffold"
      });
    }

    if (path === "/health/ready") {
      const databaseConfigured = Boolean(env.DATABASE_URL);
      return json(response, 503, {
        status: "not_ready",
        checks: {
          database: databaseConfigured ? "configured_not_verified" : "missing_configuration"
        },
        note: "Database connectivity is not implemented in this scaffold."
      });
    }

    return json(response, 404, { error: "not_found" });
  });
}
