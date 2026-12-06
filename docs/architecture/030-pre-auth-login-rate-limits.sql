-- Distributed pre-authentication login throttling without persistent raw identifiers or IP addresses.
BEGIN;

CREATE TABLE IF NOT EXISTS public.identity_login_rate_limit_buckets (
  bucket_type text NOT NULL CHECK (bucket_type IN ('IP', 'IDENTIFIER')),
  bucket_hash bytea NOT NULL CHECK (octet_length(bucket_hash) = 32),
  window_start timestamptz NOT NULL,
  hit_count integer NOT NULL CHECK (hit_count > 0),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (bucket_type, bucket_hash, window_start),
  CHECK (expires_at > window_start)
);

CREATE INDEX IF NOT EXISTS idx_identity_login_rate_limit_expiry
  ON public.identity_login_rate_limit_buckets(expires_at);

REVOKE ALL ON public.identity_login_rate_limit_buckets FROM PUBLIC;

COMMENT ON TABLE public.identity_login_rate_limit_buckets IS
  'Pre-authentication login attempt buckets keyed by KMS-HMAC fingerprints only; raw IP addresses and login identifiers are never stored.';

CREATE OR REPLACE FUNCTION public.consume_identity_login_rate_limit(
  p_bucket_type text,
  p_bucket_hash bytea,
  p_limit integer,
  p_window_seconds integer
)
RETURNS TABLE(allowed boolean, hit_count integer, retry_after_seconds integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_hit_count integer;
  v_retry_after integer;
  v_window_start timestamptz;
BEGIN
  IF p_bucket_type IS NULL OR p_bucket_type NOT IN ('IP', 'IDENTIFIER')
    OR p_bucket_hash IS NULL OR octet_length(p_bucket_hash) <> 32
    OR p_limit IS NULL OR p_window_seconds IS NULL
    OR (p_bucket_type = 'IP' AND (p_limit <> 60 OR p_window_seconds <> 300))
    OR (p_bucket_type = 'IDENTIFIER' AND (p_limit <> 8 OR p_window_seconds <> 900))
  THEN
    RAISE EXCEPTION 'INVALID_LOGIN_RATE_LIMIT_INPUT' USING ERRCODE = '22023';
  END IF;

  v_window_start := to_timestamp(
    floor(extract(epoch FROM pg_catalog.clock_timestamp()) / p_window_seconds) * p_window_seconds
  );

  INSERT INTO public.identity_login_rate_limit_buckets AS bucket
    (bucket_type, bucket_hash, window_start, hit_count, expires_at)
  VALUES (
    p_bucket_type, p_bucket_hash, v_window_start, 1,
    v_window_start + make_interval(secs => p_window_seconds)
  )
  ON CONFLICT (bucket_type, bucket_hash, window_start)
  DO UPDATE SET hit_count = bucket.hit_count + 1
  RETURNING bucket.hit_count,
    GREATEST(1, CEIL(EXTRACT(EPOCH FROM bucket.expires_at - pg_catalog.clock_timestamp())))::integer
  INTO v_hit_count, v_retry_after;

  RETURN QUERY SELECT (v_hit_count <= p_limit), v_hit_count, v_retry_after;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_identity_login_rate_limit(text, bytea, integer, integer) FROM PUBLIC;

DO $api_grant$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'elrazi_api') THEN
    REVOKE ALL ON public.identity_login_rate_limit_buckets FROM elrazi_api;
    GRANT EXECUTE ON FUNCTION public.consume_identity_login_rate_limit(text, bytea, integer, integer) TO elrazi_api;
  END IF;
END;
$api_grant$;

CREATE OR REPLACE FUNCTION public.cleanup_expired_identity_login_rate_limit_buckets()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  deleted_count integer;
BEGIN
  DELETE FROM public.identity_login_rate_limit_buckets
  WHERE expires_at < pg_catalog.clock_timestamp();
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_expired_identity_login_rate_limit_buckets() FROM PUBLIC;

DO $maintenance_grant$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'elrazi_maintenance') THEN
    GRANT EXECUTE ON FUNCTION public.cleanup_expired_identity_login_rate_limit_buckets() TO elrazi_maintenance;
  END IF;
END;
$maintenance_grant$;

COMMENT ON FUNCTION public.consume_identity_login_rate_limit(text, bytea, integer, integer) IS
  'Atomic shared IP and login-identifier throttle. EXECUTE is granted only to elrazi_api; raw identifiers and addresses are not accepted or stored.';
COMMENT ON FUNCTION public.cleanup_expired_identity_login_rate_limit_buckets() IS
  'Maintenance-only cleanup of expired pre-authentication rate-limit counters.';

COMMIT;
