ALTER TABLE "stay" ADD COLUMN "source" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "stay" ADD COLUMN "external_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "stay_external" ON "stay" USING btree ("venue_id","source","external_id");