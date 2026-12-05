const parseOrigins = (value = process.env.API_ALLOWED_ORIGINS ?? "") =>
  new Set(String(value).split(",").map((origin) => origin.trim()).filter(Boolean));

/** Reject browser cross-origin writes; native clients without browser fetch metadata remain supported. */
export function isTrustedRequestOrigin(req, { allowedOrigins = parseOrigins(), production = process.env.NODE_ENV === "production" } = {}) {
  const origin = req.headers?.origin;
  const fetchSite = req.headers?.["sec-fetch-site"];
  if (typeof origin === "string" && origin.length > 0) {
    try {
      const parsed = new URL(origin);
      if (parsed.origin !== origin || (production && parsed.protocol !== "https:")) return false;
    } catch {
      return false;
    }
    return allowedOrigins.has(origin);
  }
  if (typeof fetchSite === "string" && !["same-origin", "none"].includes(fetchSite)) return false;
  return true;
}
