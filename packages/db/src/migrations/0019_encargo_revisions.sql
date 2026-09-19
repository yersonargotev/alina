-- Apply after 0018 only within a separately authorized deployment.
-- Parallel tickets own 0016/0017/0018; this ticket owns 0019 only.
-- Quote revisions append agreement snapshots. Payments and refunds stay
-- immutable events; remaining due is payments minus refunds.
BEGIN;
ALTER TABLE encargo_agreement_revision
 ADD COLUMN IF NOT EXISTS base_revision_id text
 REFERENCES encargo_agreement_revision(id);
ALTER TABLE encargo_agreement_revision
 ADD COLUMN IF NOT EXISTS summary jsonb;
COMMIT;
