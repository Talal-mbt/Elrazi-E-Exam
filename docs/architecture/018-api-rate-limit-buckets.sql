-- Shared PostgreSQL-backed per-actor request rate-limit buckets.
BEGIN;

CREATE TABLE IF NOT EXISTS api_rate_limit_buckets (
  actor_type text NOT NULL CHECK (actor_type IN ('STUDENT','STAFF','SERVICE')),
  actor_id uuid NOT NULL,
  route_key text NOT NULL CHECK (length(route_key) BETWEEN 1 AND 80),
  window_start timestamptz NOT NULL,
  hit_count integer NOT NULL CHECK (hit_count > 0),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (actor_type, actor_id, route_key, window_start),
  CHECK (expires_at > window_start)
);

CREATE INDEX IF NOT EXISTS idx_api_rate_limit_expiry
  ON api_rate_limit_buckets(expires_at);

COMMENT ON TABLE api_rate_limit_buckets IS
  'Shared per-actor fixed-window rate limits for authenticated API routes; contains no IP address or identity-document data.';

COMMIT;
