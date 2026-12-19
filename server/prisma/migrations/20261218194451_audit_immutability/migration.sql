-- Audit records are append-only at the database level.
-- Any attempt to UPDATE or DELETE an AuditLog row is rejected by the engine.
CREATE TRIGGER IF NOT EXISTS "audit_logs_no_update"
BEFORE UPDATE ON "AuditLog"
BEGIN
  SELECT RAISE(ABORT, 'Audit logs are append-only and cannot be modified');
END;

CREATE TRIGGER IF NOT EXISTS "audit_logs_no_delete"
BEFORE DELETE ON "AuditLog"
BEGIN
  SELECT RAISE(ABORT, 'Audit logs are append-only and cannot be deleted');
END;
