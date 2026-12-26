CREATE TABLE "devices" (
	"member_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "devices_member_id_endpoint_pk" PRIMARY KEY("member_id","endpoint")
);
--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "devices_endpoint_index" ON "devices" USING btree ("endpoint");