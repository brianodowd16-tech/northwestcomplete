CREATE TABLE "marketing_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"staff_id" uuid,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketing_partner" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"code" text NOT NULL,
	"stage" text DEFAULT 'contacted' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketing_plan" (
	"venue_id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"budget_cents" integer DEFAULT 500000 NOT NULL,
	"channels" jsonb NOT NULL,
	"goals" jsonb NOT NULL,
	"auto_rebalance" boolean DEFAULT true NOT NULL,
	"target_year" integer DEFAULT 2027 NOT NULL,
	"target_multiple" integer DEFAULT 5 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketing_spend" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"week_start" date NOT NULL,
	"channel" text NOT NULL,
	"spend_cents" integer NOT NULL,
	"revenue_cents" integer DEFAULT 0 NOT NULL,
	"source" text DEFAULT 'entered' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "marketing_log" ADD CONSTRAINT "marketing_log_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_partner" ADD CONSTRAINT "marketing_partner_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_plan" ADD CONSTRAINT "marketing_plan_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_spend" ADD CONSTRAINT "marketing_spend_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "marketing_log_venue" ON "marketing_log" USING btree ("venue_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "marketing_partner_code" ON "marketing_partner" USING btree ("venue_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "marketing_spend_week" ON "marketing_spend" USING btree ("venue_id","week_start","channel");