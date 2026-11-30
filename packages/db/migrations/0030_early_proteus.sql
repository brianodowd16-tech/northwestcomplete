CREATE TABLE "age_check" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"session_ref" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	CONSTRAINT "age_check_session_ref_unique" UNIQUE("session_ref")
);
--> statement-breakpoint
ALTER TABLE "customer" ADD COLUMN "revolut_sub" text;--> statement-breakpoint
ALTER TABLE "age_check" ADD CONSTRAINT "age_check_customer_id_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customer"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "age_check_customer" ON "age_check" USING btree ("customer_id");--> statement-breakpoint
ALTER TABLE "customer" ADD CONSTRAINT "customer_revolut_sub_unique" UNIQUE("revolut_sub");