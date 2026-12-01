CREATE TABLE "daily_spin" (
	"membership_id" uuid NOT NULL,
	"date" date NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"points" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "daily_spin_membership_id_date_pk" PRIMARY KEY("membership_id","date")
);
--> statement-breakpoint
ALTER TABLE "daily_spin" ADD CONSTRAINT "daily_spin_membership_id_membership_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."membership"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_spin" ADD CONSTRAINT "daily_spin_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;