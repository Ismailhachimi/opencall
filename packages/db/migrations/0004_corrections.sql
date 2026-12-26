ALTER TABLE "ai_usage" DROP CONSTRAINT "ai_usage_workspace_id_workspaces_id_fk";
--> statement-breakpoint
ALTER TABLE "ai_usage" ALTER COLUMN "workspace_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "paid_by_server" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "call_insights" ADD COLUMN "trying_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "coaching_notes" ADD COLUMN "trying_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "kb_gap_calls" ADD COLUMN "recording_id" uuid;--> statement-breakpoint
ALTER TABLE "privacy_settings" ADD COLUMN "expire_from" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_gap_calls" ADD CONSTRAINT "kb_gap_calls_recording_id_recordings_id_fk" FOREIGN KEY ("recording_id") REFERENCES "public"."recordings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_usage_created_at_index" ON "ai_usage" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "ai_usage_call_id_index" ON "ai_usage" USING btree ("call_id");--> statement-breakpoint
CREATE INDEX "kb_gap_calls_recording_id_index" ON "kb_gap_calls" USING btree ("recording_id");--> statement-breakpoint
-- Organizations that exist already kept everything until now: a month to choose the periods before the first deletion.
INSERT INTO "privacy_settings" ("workspace_id", "expire_from") SELECT "id", now() + interval '30 days' FROM "workspaces"
ON CONFLICT ("workspace_id") DO NOTHING;--> statement-breakpoint
-- Tools that were connected before erasures existed must hear about them too.
UPDATE "webhooks" SET "events" = "events" || '["contact.erased"]'::jsonb WHERE NOT "events" ? 'contact.erased';
