/** Strict response headers for the JSON API and health endpoints. */
export function securityHeaders({ production = false } = {}) {
  return {
    "content-security-policy": "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "cross-origin-resource-policy": "same-origin",
    "cache-control": "no-store",
    ...(production ? { "strict-transport-security": "max-age=63072000; includeSubDomains" } : {})
  };
}
