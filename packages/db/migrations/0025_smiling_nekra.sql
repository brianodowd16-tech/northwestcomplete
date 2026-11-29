CREATE TABLE "books_bill" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"date" date NOT NULL,
	"supplier" text NOT NULL,
	"account" text NOT NULL,
	"net_cents" integer NOT NULL,
	"vat_rate" text DEFAULT '23' NOT NULL,
	"vat_cents" integer DEFAULT 0 NOT NULL,
	"paid_at" date,
	"note" text DEFAULT '' NOT NULL,
	"staff_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "books_period" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"period_key" text NOT NULL,
	"filed" jsonb NOT NULL,
	"filed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"staff_id" uuid
);
--> statement-breakpoint
ALTER TABLE "delivery" ADD COLUMN "vat_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "books_bill" ADD CONSTRAINT "books_bill_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "books_period" ADD CONSTRAINT "books_period_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "books_bill_venue_date" ON "books_bill" USING btree ("venue_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "books_period_unique" ON "books_period" USING btree ("venue_id","period_key");