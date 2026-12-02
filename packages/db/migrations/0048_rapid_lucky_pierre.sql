ALTER TABLE "fix_task" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "till_import" ADD COLUMN "source" text DEFAULT 'csv' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "fix_task_external" ON "fix_task" USING btree ("venue_id","external_id");