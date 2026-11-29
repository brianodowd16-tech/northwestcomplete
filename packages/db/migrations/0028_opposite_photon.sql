CREATE TABLE "spend_link" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"staff_id" uuid,
	"label" text NOT NULL,
	"paid_with" text DEFAULT 'company_card' NOT NULL,
	"default_unit" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "books_bill" ADD COLUMN "unit" text;--> statement-breakpoint
ALTER TABLE "books_bill" ADD COLUMN "source_order_id" uuid;--> statement-breakpoint
ALTER TABLE "books_bill" ADD COLUMN "receipt_data" jsonb;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "expense_venue_id" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "expense_unit" text;--> statement-breakpoint
ALTER TABLE "venue" ADD COLUMN "business_units" jsonb;--> statement-breakpoint
ALTER TABLE "spend_link" ADD CONSTRAINT "spend_link_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spend_link" ADD CONSTRAINT "spend_link_customer_id_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customer"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "spend_link_unique" ON "spend_link" USING btree ("venue_id","customer_id");--> statement-breakpoint
CREATE INDEX "spend_link_customer" ON "spend_link" USING btree ("customer_id");