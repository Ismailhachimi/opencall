CREATE TABLE "call_requests" (
	"call_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"version" uuid NOT NULL,
	"seq" integer DEFAULT -1 NOT NULL,
	"ready_at" timestamp with time zone,
	"talking_at" timestamp with time zone,
	"over_at" timestamp with time zone,
	"note" jsonb,
	"danger" boolean DEFAULT false NOT NULL,
	"confirmed" boolean DEFAULT false NOT NULL,
	"unanswered" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"lines" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"usage_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "numbers" ADD COLUMN "assistant" text DEFAULT 'off' NOT NULL;--> statement-breakpoint
ALTER TABLE "prompts" ADD COLUMN "voice" text;--> statement-breakpoint
ALTER TABLE "call_requests" ADD CONSTRAINT "call_requests_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_requests" ADD CONSTRAINT "call_requests_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "call_requests_workspace_id_created_at_index" ON "call_requests" USING btree ("workspace_id","created_at");