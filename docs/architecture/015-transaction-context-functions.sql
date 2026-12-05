-- Transaction-local identity accessors used by subsequent RLS policies.
-- No table policies are enabled here: policies are added only with role/grant and
-- column-projection tests for each data group.
BEGIN;

CREATE OR REPLACE FUNCTION public.app_actor_type()
RETURNS text
LANGUAGE sql
STABLE
PARALLEL SAFE
AS $$
  SELECT NULLIF(current_setting('app.actor_type', true), '')
$$;

CREATE OR REPLACE FUNCTION public.app_actor_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
PARALLEL SAFE
AS $$
DECLARE
  actor_value text;
BEGIN
  actor_value := NULLIF(current_setting('app.actor_id', true), '');
  IF actor_value IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN actor_value::uuid;
EXCEPTION WHEN invalid_text_representation THEN
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.app_staff_global_access()
RETURNS boolean
LANGUAGE sql
STABLE
PARALLEL SAFE
AS $$
  SELECT COALESCE(NULLIF(current_setting('app.staff_global_access', true), '') = 'true', false)
$$;

CREATE OR REPLACE FUNCTION public.app_staff_has_college(target_college_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
PARALLEL SAFE
AS $$
  SELECT COALESCE(
    (current_setting('app.staff_college_ids', true)::jsonb) ? target_college_id::text,
    false
  )
$$;

CREATE OR REPLACE FUNCTION public.app_staff_has_department(target_department_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
PARALLEL SAFE
AS $$
  SELECT COALESCE(
    (current_setting('app.staff_department_ids', true)::jsonb) ? target_department_id::text,
    false
  )
$$;

COMMENT ON FUNCTION public.app_actor_type() IS
  'Returns the transaction-local authenticated actor type; NULL outside a protected request.';
COMMENT ON FUNCTION public.app_actor_id() IS
  'Returns the transaction-local authenticated actor UUID; NULL when absent or malformed.';
COMMENT ON FUNCTION public.app_staff_global_access() IS
  'Returns true only when the authenticated server context explicitly carries a global staff assignment.';
COMMENT ON FUNCTION public.app_staff_has_college(uuid) IS
  'Checks a college UUID against verified staff assignments set by the server transaction context.';
COMMENT ON FUNCTION public.app_staff_has_department(uuid) IS
  'Checks a department UUID against verified staff assignments set by the server transaction context.';

COMMIT;
