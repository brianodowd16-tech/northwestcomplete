CREATE TABLE "audit_run" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"answers" jsonb NOT NULL,
	"score" integer NOT NULL,
	"passed" boolean NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_template" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"name" text NOT NULL,
	"items" jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "campaign" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"name" text NOT NULL,
	"segment" text NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"recipients" integer DEFAULT 0 NOT NULL,
	"sent_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "complaint" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"source" text NOT NULL,
	"category" text NOT NULL,
	"severity" text DEFAULT 'normal' NOT NULL,
	"summary" text NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"guest_name" text DEFAULT '' NOT NULL,
	"contact" text DEFAULT '' NOT NULL,
	"customer_id" uuid,
	"order_id" uuid,
	"feedback_id" uuid,
	"review_id" uuid,
	"status" text DEFAULT 'open' NOT NULL,
	"owner_id" uuid,
	"logged_by" uuid,
	"first_response_at" timestamp with time zone,
	"resolution" text DEFAULT '' NOT NULL,
	"gesture" text DEFAULT 'none' NOT NULL,
	"gesture_cents" integer DEFAULT 0 NOT NULL,
	"root_cause" text DEFAULT '' NOT NULL,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "guest_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"order_id" uuid,
	"customer_id" uuid,
	"rating" integer NOT NULL,
	"nps" integer,
	"comment" text DEFAULT '' NOT NULL,
	"contact" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "qr_link" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"code" text NOT NULL,
	"label" text NOT NULL,
	"purpose" text NOT NULL,
	"target" text NOT NULL,
	"colour" text DEFAULT '#111111' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qr_link_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "qr_scan" (
	"qr_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"date" date NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "qr_scan_qr_id_date_pk" PRIMARY KEY("qr_id","date")
);
--> statement-breakpoint
CREATE TABLE "review" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	"rating" integer NOT NULL,
	"text" text DEFAULT '' NOT NULL,
	"author" text DEFAULT '' NOT NULL,
	"posted_at" timestamp with time zone NOT NULL,
	"reply" text,
	"replied_at" timestamp with time zone,
	"reply_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sop" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"title" text NOT NULL,
	"category" text DEFAULT 'other' NOT NULL,
	"body" text NOT NULL,
	"quiz" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"must_read" boolean DEFAULT true NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sop_read" (
	"sop_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"tenant_id" uuid NOT NULL,
	"score" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sop_read_sop_id_staff_id_version_pk" PRIMARY KEY("sop_id","staff_id","version")
);
--> statement-breakpoint
ALTER TABLE "audit_run" ADD CONSTRAINT "audit_run_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_run" ADD CONSTRAINT "audit_run_template_id_audit_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."audit_template"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_template" ADD CONSTRAINT "audit_template_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign" ADD CONSTRAINT "campaign_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "complaint" ADD CONSTRAINT "complaint_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_feedback" ADD CONSTRAINT "guest_feedback_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_link" ADD CONSTRAINT "qr_link_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_scan" ADD CONSTRAINT "qr_scan_qr_id_qr_link_id_fk" FOREIGN KEY ("qr_id") REFERENCES "public"."qr_link"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review" ADD CONSTRAINT "review_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sop" ADD CONSTRAINT "sop_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sop_read" ADD CONSTRAINT "sop_read_sop_id_sop_id_fk" FOREIGN KEY ("sop_id") REFERENCES "public"."sop"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sop_read" ADD CONSTRAINT "sop_read_staff_id_staff_user_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_run_venue" ON "audit_run" USING btree ("venue_id","created_at");--> statement-breakpoint
CREATE INDEX "campaign_venue" ON "campaign" USING btree ("venue_id");--> statement-breakpoint
CREATE INDEX "complaint_venue" ON "complaint" USING btree ("venue_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "complaint_feedback" ON "complaint" USING btree ("feedback_id");--> statement-breakpoint
CREATE UNIQUE INDEX "complaint_review" ON "complaint" USING btree ("review_id");--> statement-breakpoint
CREATE INDEX "guest_feedback_venue" ON "guest_feedback" USING btree ("venue_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "guest_feedback_order" ON "guest_feedback" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "qr_link_venue" ON "qr_link" USING btree ("venue_id");--> statement-breakpoint
CREATE UNIQUE INDEX "review_external" ON "review" USING btree ("venue_id","source","external_id");--> statement-breakpoint
CREATE INDEX "review_venue" ON "review" USING btree ("venue_id","posted_at");--> statement-breakpoint
CREATE INDEX "sop_venue" ON "sop" USING btree ("venue_id");