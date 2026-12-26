CREATE TABLE "number_purchases" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"connection_id" uuid,
	"member_id" uuid,
	"e164" text NOT NULL,
	"managed" boolean NOT NULL,
	"price" text,
	"currency" text NOT NULL,
	"bought_at" timestamp with time zone,
	"released_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "members_user_id_index";--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "managed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "connections" ADD COLUMN "managed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "included_numbers" integer;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "included_minutes" integer;--> statement-breakpoint
ALTER TABLE "number_purchases" ADD CONSTRAINT "number_purchases_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "number_purchases" ADD CONSTRAINT "number_purchases_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "number_purchases" ADD CONSTRAINT "number_purchases_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "number_purchases_workspace_id_index" ON "number_purchases" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "connections_managed_idx" ON "connections" USING btree ("workspace_id") WHERE "connections"."managed";--> statement-breakpoint
CREATE INDEX "connections_workspace_id_index" ON "connections" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "members_user_id_workspace_id_index" ON "members" USING btree ("user_id","workspace_id");