CREATE TABLE "bank_account" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"last_import_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bank_line" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"bank_account_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"date" date NOT NULL,
	"amount_cents" integer NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"how" jsonb,
	"match_ref" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bank_rule" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"contains" text NOT NULL,
	"account" text NOT NULL,
	"vat_rate" text DEFAULT '23' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "books_invoice" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"number" text NOT NULL,
	"customer" text NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"date" date NOT NULL,
	"due_date" date NOT NULL,
	"lines" jsonb NOT NULL,
	"total_cents" integer NOT NULL,
	"status" text DEFAULT 'sent' NOT NULL,
	"paid_at" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "books_journal" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"date" date NOT NULL,
	"memo" text DEFAULT '' NOT NULL,
	"lines" jsonb NOT NULL,
	"opening" boolean DEFAULT false NOT NULL,
	"staff_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payroll_run" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"pay_date" date NOT NULL,
	"gross_cents" integer NOT NULL,
	"tips_cents" integer DEFAULT 0 NOT NULL,
	"employer_prsi_cents" integer NOT NULL,
	"paye_cents" integer NOT NULL,
	"usc_cents" integer NOT NULL,
	"employee_prsi_cents" integer NOT NULL,
	"other_deductions_cents" integer DEFAULT 0 NOT NULL,
	"net_cents" integer NOT NULL,
	"staff_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "books_bill" ADD COLUMN "paid_line_id" uuid;--> statement-breakpoint
ALTER TABLE "books_bill" ADD COLUMN "due_date" date;--> statement-breakpoint
ALTER TABLE "venue" ADD COLUMN "books_locked_to" date;--> statement-breakpoint
ALTER TABLE "bank_account" ADD CONSTRAINT "bank_account_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_line" ADD CONSTRAINT "bank_line_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_line" ADD CONSTRAINT "bank_line_bank_account_id_bank_account_id_fk" FOREIGN KEY ("bank_account_id") REFERENCES "public"."bank_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_rule" ADD CONSTRAINT "bank_rule_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "books_invoice" ADD CONSTRAINT "books_invoice_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "books_journal" ADD CONSTRAINT "books_journal_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_run" ADD CONSTRAINT "payroll_run_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bank_account_kind" ON "bank_account" USING btree ("venue_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "bank_line_ext" ON "bank_line" USING btree ("bank_account_id","external_id");--> statement-breakpoint
CREATE INDEX "bank_line_venue" ON "bank_line" USING btree ("venue_id","status","date");--> statement-breakpoint
CREATE INDEX "bank_line_match" ON "bank_line" USING btree ("venue_id","match_ref");--> statement-breakpoint
CREATE UNIQUE INDEX "books_invoice_number" ON "books_invoice" USING btree ("venue_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "payroll_run_period" ON "payroll_run" USING btree ("venue_id","period_end");