CREATE TABLE "day_close" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"status" text DEFAULT 'closed' NOT NULL,
	"terminal_cents" integer,
	"cash_variance_cents" integer DEFAULT 0 NOT NULL,
	"card_variance_cents" integer DEFAULT 0 NOT NULL,
	"cash_reason" text,
	"card_reason" text,
	"next_float_cents" integer DEFAULT 0 NOT NULL,
	"lodgement_cents" integer DEFAULT 0 NOT NULL,
	"bag_ref" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"snapshot" jsonb NOT NULL,
	"closed_by" uuid NOT NULL,
	"closed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reopened_by" uuid,
	"reopen_reason" text
);
--> statement-breakpoint
ALTER TABLE "cash_up" ADD COLUMN "drawer" text DEFAULT 'Main' NOT NULL;--> statement-breakpoint
ALTER TABLE "cash_up" ADD COLUMN "paid_out_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "cash_up" ADD COLUMN "paid_out_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "cash_up" ADD COLUMN "denoms" jsonb;--> statement-breakpoint
ALTER TABLE "day_close" ADD CONSTRAINT "day_close_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "day_close_unit" ON "day_close" USING btree ("venue_id","business_date");