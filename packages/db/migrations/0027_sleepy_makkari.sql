CREATE TABLE "books_budget" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"account" text NOT NULL,
	"monthly_cents" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "employee_pay" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"frequency" text DEFAULT 'weekly' NOT NULL,
	"rpn" jsonb NOT NULL,
	"iban_enc" text,
	"iban_last4" text,
	"employment_id" text DEFAULT '' NOT NULL,
	"prior_ytd" jsonb,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payslip" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"name" text NOT NULL,
	"period" integer NOT NULL,
	"minutes" integer DEFAULT 0 NOT NULL,
	"gross_cents" integer NOT NULL,
	"tips_cents" integer DEFAULT 0 NOT NULL,
	"paye_cents" integer NOT NULL,
	"usc_cents" integer NOT NULL,
	"employee_prsi_cents" integer NOT NULL,
	"employer_prsi_cents" integer NOT NULL,
	"net_cents" integer NOT NULL,
	"ytd" jsonb NOT NULL,
	"emailed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "bank_account" ADD COLUMN "iban" text;--> statement-breakpoint
ALTER TABLE "books_bill" ADD COLUMN "life_months" integer;--> statement-breakpoint
ALTER TABLE "books_bill" ADD COLUMN "claim_staff_id" uuid;--> statement-breakpoint
ALTER TABLE "books_bill" ADD COLUMN "receipt" text;--> statement-breakpoint
ALTER TABLE "books_invoice" ADD COLUMN "kind" text DEFAULT 'invoice' NOT NULL;--> statement-breakpoint
ALTER TABLE "books_invoice" ADD COLUMN "repeat_months" integer;--> statement-breakpoint
ALTER TABLE "books_invoice" ADD COLUMN "next_date" date;--> statement-breakpoint
ALTER TABLE "books_invoice" ADD COLUMN "pay_token" text;--> statement-breakpoint
ALTER TABLE "books_invoice" ADD COLUMN "reminders_sent" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "invoice_id" uuid;--> statement-breakpoint
ALTER TABLE "payroll_run" ADD COLUMN "status" text DEFAULT 'final' NOT NULL;--> statement-breakpoint
ALTER TABLE "books_budget" ADD CONSTRAINT "books_budget_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_pay" ADD CONSTRAINT "employee_pay_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_pay" ADD CONSTRAINT "employee_pay_staff_id_staff_user_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payslip" ADD CONSTRAINT "payslip_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payslip" ADD CONSTRAINT "payslip_run_id_payroll_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."payroll_run"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "books_budget_account" ON "books_budget" USING btree ("venue_id","account");--> statement-breakpoint
CREATE UNIQUE INDEX "employee_pay_staff" ON "employee_pay" USING btree ("venue_id","staff_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payslip_run_staff" ON "payslip" USING btree ("run_id","staff_id");