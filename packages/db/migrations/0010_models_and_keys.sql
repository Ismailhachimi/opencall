CREATE TABLE "ai_keys" (
	"workspace_id" uuid NOT NULL,
	"service" text NOT NULL,
	"secret" text,
	"base_url" text,
	"model" text,
	"price" jsonb,
	"checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_keys_workspace_id_service_pk" PRIMARY KEY("workspace_id","service")
);
--> statement-breakpoint
ALTER TABLE "ai_settings" ADD COLUMN "choices" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_settings" ADD COLUMN "voice" jsonb;--> statement-breakpoint
ALTER TABLE "ai_settings" ADD COLUMN "pauses" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "seconds" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "characters" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "prompts" ADD COLUMN "language" text;--> statement-breakpoint
ALTER TABLE "prompts" ADD COLUMN "voice" text;--> statement-breakpoint
ALTER TABLE "ai_keys" ADD CONSTRAINT "ai_keys_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- The one service of each organization becomes the first of its keys. The key stays sealed, and goes to the same address.
CREATE TEMPORARY TABLE "moved" ON COMMIT DROP AS
SELECT
  "workspace_id", "secret", "insight_model" AS "main", "paused_reason",
  CASE
    WHEN "provider" = 'openai' AND "base_url" ~* '^https://api\.mistral\.ai(/|$)' THEN 'mistral'
    WHEN "provider" = 'openai' AND "base_url" IS NOT NULL AND "base_url" !~* '^https://api\.openai\.com(/|$)' THEN 'custom'
    ELSE "provider"
  END AS "service",
  -- Without a second model, these services used the first one for the advice too. Anthropic had its own.
  CASE WHEN "provider" = 'openai' THEN coalesce("coaching_model", "insight_model") ELSE "coaching_model" END AS "second",
  "base_url",
  (SELECT jsonb_object_agg("model", jsonb_build_object(
      'input', ("price" ->> 'input')::float8 / 1000000,
      'output', ("price" ->> 'output')::float8 / 1000000))
    FROM jsonb_each("prices") AS "p"("model", "price")) AS "prices"
FROM "ai_settings" WHERE "provider" IS NOT NULL;--> statement-breakpoint
INSERT INTO "ai_keys" ("workspace_id", "service", "secret", "base_url", "model", "price")
SELECT
  "workspace_id", "service", "secret",
  CASE WHEN "service" IN ('custom', 'ollama', 'anthropic') THEN "base_url" END,
  CASE WHEN "service" IN ('custom', 'ollama') THEN "main" END,
  CASE WHEN "service" = 'custom' THEN "prices" -> "main" END
FROM "moved";--> statement-breakpoint
UPDATE "ai_settings" AS "s" SET
  "choices" = CASE WHEN "m"."main" IS NULL OR "m"."service" IN ('custom', 'ollama') THEN '{}'::jsonb
      ELSE jsonb_build_object('summary', jsonb_strip_nulls(jsonb_build_object(
        'service', "m"."service", 'model', "m"."main", 'price', "m"."prices" -> "m"."main"))) END
    || CASE WHEN "m"."second" IS NULL OR "m"."service" = 'ollama' THEN '{}'::jsonb
      ELSE jsonb_build_object('advice', jsonb_strip_nulls(jsonb_build_object(
        'service', "m"."service", 'model', "m"."second", 'price', "m"."prices" -> "m"."second"))) END,
  "pauses" = CASE WHEN "m"."paused_reason" IS NULL THEN '{}'::jsonb
    ELSE jsonb_build_object("m"."service", "m"."paused_reason") END
FROM "moved" AS "m" WHERE "m"."workspace_id" = "s"."workspace_id";--> statement-breakpoint
-- Which voice read the messages was not kept: the words tell.
UPDATE "prompts" SET "language" =
  CASE WHEN "text" ~* '\m(vous|nous|votre|notre|bonjour|appel|merci|est|les|des|pour)\M' THEN 'fr' ELSE 'en' END
WHERE "source" = 'tts';--> statement-breakpoint
ALTER TABLE "ai_settings" DROP COLUMN "provider";--> statement-breakpoint
ALTER TABLE "ai_settings" DROP COLUMN "base_url";--> statement-breakpoint
ALTER TABLE "ai_settings" DROP COLUMN "secret";--> statement-breakpoint
ALTER TABLE "ai_settings" DROP COLUMN "insight_model";--> statement-breakpoint
ALTER TABLE "ai_settings" DROP COLUMN "coaching_model";--> statement-breakpoint
ALTER TABLE "ai_settings" DROP COLUMN "prices";--> statement-breakpoint
ALTER TABLE "ai_settings" DROP COLUMN "paused_reason";