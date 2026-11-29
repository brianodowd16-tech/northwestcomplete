ALTER TABLE "venue" ADD COLUMN "payroll_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "venue" ADD COLUMN "features" jsonb;