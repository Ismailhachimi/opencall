ALTER TABLE "calls" ADD COLUMN "left_on_hold" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Calls of the past: they waited at the last of these steps, and none of us ended the call.
UPDATE "calls" SET "left_on_hold" = true
WHERE "status" = 'ended' AND "outcome" = 'answered' AND "on_hold_count" > 0
	AND (
		SELECT "type" FROM "call_events"
		WHERE "call_id" = "calls"."id" AND "type" IN ('hold', 'transfer.started', 'resume', 'transferred', 'transfer.cancelled')
		ORDER BY "id" DESC LIMIT 1
	) IN ('hold', 'transfer.started')
	AND NOT EXISTS (SELECT FROM "call_events" WHERE "call_id" = "calls"."id" AND "type" IN ('hangup', 'limit_reached'));
