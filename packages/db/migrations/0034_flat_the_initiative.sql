CREATE TABLE "shift_offer" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"rota_shift_id" uuid,
	"from_staff_id" uuid,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"role" text DEFAULT 'bar' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"claimed_by" uuid,
	"status" text DEFAULT 'open' NOT NULL,
	"decided_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "staff_shift" ADD COLUMN "break_minutes" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_shift" ADD COLUMN "break_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "staff_shift" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "staff_shift" ADD COLUMN "approved_by" uuid;--> statement-breakpoint
ALTER TABLE "staff_shift" ADD COLUMN "adjust_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "venue" ADD COLUMN "labour_target_pct" integer DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE "shift_offer" ADD CONSTRAINT "shift_offer_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_offer" ADD CONSTRAINT "shift_offer_rota_shift_id_rota_shift_id_fk" FOREIGN KEY ("rota_shift_id") REFERENCES "public"."rota_shift"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shift_offer_venue" ON "shift_offer" USING btree ("venue_id","status");