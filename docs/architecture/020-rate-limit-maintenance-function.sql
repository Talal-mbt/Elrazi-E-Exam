-- Narrow SECURITY DEFINER maintenance function for expired rate-limit rows.
-- The function is owned by the schema owner during production migration (SET ROLE).
BEGIN;

CREATE OR REPLACE FUNCTION public.cleanup_expired_rate_limit_buckets()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  deleted_count integer;
BEGIN
  DELETE FROM public.api_rate_limit_buckets
  WHERE expires_at < pg_catalog.now();
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_expired_rate_limit_buckets() FROM PUBLIC;

COMMENT ON FUNCTION public.cleanup_expired_rate_limit_buckets() IS
  'Deletes only expired rate-limit buckets; grant EXECUTE to a separate maintenance identity, never to the API runtime role.';

COMMIT;
