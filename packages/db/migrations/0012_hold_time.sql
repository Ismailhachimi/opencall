ALTER TABLE "calls" ADD COLUMN "on_hold_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "on_hold_ms" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "on_hold_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "recordings" ADD COLUMN "gaps" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- Calls of the past: their events already say when each hold began and ended.
WITH steps AS (
	SELECT "call_id", "id", "created_at", "type" IN ('hold', 'transfer.started') AS "begins"
	FROM "call_events"
	WHERE "type" IN ('hold', 'transfer.started', 'resume', 'transferred', 'transfer.cancelled', 'ended')
), changes AS (
	SELECT *, lag("begins", 1, false) OVER (PARTITION BY "call_id" ORDER BY "id") AS "before" FROM steps
), spans AS (
	SELECT "call_id", "begins", "created_at",
		lead("created_at") OVER (PARTITION BY "call_id" ORDER BY "id") AS "until"
	FROM changes WHERE "begins" <> "before"
), totals AS (
	SELECT "call_id", count(*) AS "times", sum(extract(epoch FROM "until" - "created_at")) * 1000 AS "ms"
	FROM spans WHERE "begins" AND "until" IS NOT NULL GROUP BY "call_id"
)
UPDATE "calls" SET "on_hold_ms" = round(totals."ms")::int, "on_hold_count" = totals."times"
FROM totals WHERE "calls"."id" = totals."call_id" AND "calls"."status" = 'ended';
