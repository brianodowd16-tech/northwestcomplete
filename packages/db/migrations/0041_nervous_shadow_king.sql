CREATE TABLE "safety_register" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"date" date NOT NULL,
	"ok" boolean NOT NULL,
	"seconds" integer,
	"note" text DEFAULT '' NOT NULL,
	"action" text,
	"staff_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "venue" ADD COLUMN "fire_assembly" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "safety_register" ADD CONSTRAINT "safety_register_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "safety_register_venue" ON "safety_register" USING btree ("venue_id","kind","date");