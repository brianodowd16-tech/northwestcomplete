CREATE TABLE "fix_location" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fix_photo" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"mime" text NOT NULL,
	"data" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fix_plan" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"location_id" uuid,
	"title" text NOT NULL,
	"every" text NOT NULL,
	"start_on" date NOT NULL,
	"proof" boolean DEFAULT false NOT NULL,
	"contractor" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fix_task" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"location_id" uuid,
	"plan_id" uuid,
	"due_on" date,
	"title" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"priority" text DEFAULT 'normal' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"reported_by" uuid,
	"reporter_name" text DEFAULT '' NOT NULL,
	"assigned_to" uuid,
	"contractor" text DEFAULT '' NOT NULL,
	"contractor_token_hash" text,
	"contractor_token_expires" timestamp with time zone,
	"done_at" timestamp with time zone,
	"done_by" text DEFAULT '' NOT NULL,
	"done_note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "fix_location" ADD CONSTRAINT "fix_location_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fix_photo" ADD CONSTRAINT "fix_photo_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fix_photo" ADD CONSTRAINT "fix_photo_task_id_fix_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."fix_task"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fix_plan" ADD CONSTRAINT "fix_plan_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fix_plan" ADD CONSTRAINT "fix_plan_location_id_fix_location_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."fix_location"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fix_task" ADD CONSTRAINT "fix_task_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fix_task" ADD CONSTRAINT "fix_task_location_id_fix_location_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."fix_location"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fix_task" ADD CONSTRAINT "fix_task_plan_id_fix_plan_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."fix_plan"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "fix_location_code" ON "fix_location" USING btree ("venue_id","code");--> statement-breakpoint
CREATE INDEX "fix_photo_task" ON "fix_photo" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX "fix_plan_venue" ON "fix_plan" USING btree ("venue_id");--> statement-breakpoint
CREATE INDEX "fix_task_venue" ON "fix_task" USING btree ("venue_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "fix_task_plan_due" ON "fix_task" USING btree ("plan_id","due_on");--> statement-breakpoint
CREATE INDEX "fix_task_token" ON "fix_task" USING btree ("contractor_token_hash");