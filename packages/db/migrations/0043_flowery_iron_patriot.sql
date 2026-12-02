CREATE TABLE "cash_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"drawer" text NOT NULL,
	"kind" text NOT NULL,
	"cents" integer NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"staff_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "drawer" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "refund_drawer" text;--> statement-breakpoint
ALTER TABLE "venue" ADD COLUMN "drawers" jsonb DEFAULT '["Bar"]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "cash_event" ADD CONSTRAINT "cash_event_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cash_event_day" ON "cash_event" USING btree ("venue_id","business_date");