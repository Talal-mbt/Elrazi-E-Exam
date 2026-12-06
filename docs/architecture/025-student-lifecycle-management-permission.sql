-- Explicit permission for audited student academic lifecycle commands.
BEGIN;
INSERT INTO permissions (code, description)
VALUES ('student.manage', 'Record approved student admission, promotion, repetition, freeze, reactivation, transfer, withdrawal and graduation lifecycle events')
ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description;
COMMIT;
