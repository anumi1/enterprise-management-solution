-- AlterTable
ALTER TABLE "sla_tracking" ADD COLUMN     "slack_alerted_at" TIMESTAMP(3);


-- Breaches recorded before Slack alerting existed are marked as already alerted,
-- so enabling SLACK_WEBHOOK_URL does not post the historical backlog.
UPDATE "sla_tracking" SET "slack_alerted_at" = now() WHERE "status" = 'BREACHED';
