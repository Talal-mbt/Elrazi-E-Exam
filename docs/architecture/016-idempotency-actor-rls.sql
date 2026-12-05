-- First narrow RLS policy: idempotency records are private to their authenticated actor.
-- This policy is intentionally limited to a table whose request access paths are now
-- wrapped by the transaction context. Other tables remain pending individual query/grant audits.
BEGIN;

ALTER TABLE api_idempotency_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS api_idempotency_actor_isolation ON api_idempotency_records;
CREATE POLICY api_idempotency_actor_isolation
ON api_idempotency_records
FOR ALL
USING (
  principal_type = public.app_actor_type()
  AND principal_id = public.app_actor_id()
)
WITH CHECK (
  principal_type = public.app_actor_type()
  AND principal_id = public.app_actor_id()
);

COMMENT ON POLICY api_idempotency_actor_isolation ON api_idempotency_records IS
  'Restricts idempotency records to the exact actor UUID and actor type set in the authenticated request transaction.';

COMMIT;
