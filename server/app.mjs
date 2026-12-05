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

export function createAppServer({ env = process.env, attemptRouteHandler = null, databasePool = null, serviceMode = "scaffold" } = {}) {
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
        mode: serviceMode
      });
    }

    if (path === "/health/ready") {
      if (!databasePool) {
        return json(response, 503, {
          status: "not_ready",
          checks: { database: env.DATABASE_URL ? "configured_not_connected" : "missing_configuration" }
        });
      }
      try {
        await databasePool.query("SELECT 1");
        return json(response, 200, { status: "ready", checks: { database: "connected" } });
      } catch {
        return json(response, 503, { status: "not_ready", checks: { database: "unavailable" } });
      }
    }

    return json(response, 404, { error: "not_found" });
  });
}
