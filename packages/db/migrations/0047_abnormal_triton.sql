ALTER TABLE "staff_user" ADD COLUMN "username" text;--> statement-breakpoint
ALTER TABLE "staff_user" ADD CONSTRAINT "staff_user_username_unique" UNIQUE("username");