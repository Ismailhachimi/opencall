ALTER TABLE "members" ADD COLUMN "paused_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "pause_sec" integer DEFAULT 0 NOT NULL;