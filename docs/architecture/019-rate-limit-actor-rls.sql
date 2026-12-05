-- Per-actor isolation for shared rate-limit counters.
BEGIN;

ALTER TABLE api_rate_limit_buckets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS api_rate_limit_actor_isolation ON api_rate_limit_buckets;
CREATE POLICY api_rate_limit_actor_isolation
ON api_rate_limit_buckets
FOR ALL
USING (
  actor_type = public.app_actor_type()
  AND actor_id = public.app_actor_id()
)
WITH CHECK (
  actor_type = public.app_actor_type()
  AND actor_id = public.app_actor_id()
);

COMMENT ON POLICY api_rate_limit_actor_isolation ON api_rate_limit_buckets IS
  'Only the authenticated actor may read or update their own rate-limit buckets. Expired-row cleanup is a separate maintenance operation.';

COMMIT;
