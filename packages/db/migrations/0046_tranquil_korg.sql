CREATE TABLE "event_ticket" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"occurs_at" timestamp with time zone NOT NULL,
	"customer_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"qty" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"code" text NOT NULL,
	"checked_in_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_ticket_code_unique" UNIQUE("code")
);
--> statement-breakpoint
ALTER TABLE "venue_event" ADD COLUMN "ticket_capacity" integer;--> statement-breakpoint
ALTER TABLE "venue_event" ADD COLUMN "ticket_drinks_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "venue_event" ADD COLUMN "ticket_food_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "event_ticket" ADD CONSTRAINT "event_ticket_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_ticket" ADD CONSTRAINT "event_ticket_event_id_venue_event_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."venue_event"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_ticket" ADD CONSTRAINT "event_ticket_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "event_ticket_occ" ON "event_ticket" USING btree ("event_id","occurs_at");--> statement-breakpoint
CREATE UNIQUE INDEX "event_ticket_order" ON "event_ticket" USING btree ("order_id");