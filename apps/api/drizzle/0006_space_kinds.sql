ALTER TABLE "spaces" ADD COLUMN "kind" text DEFAULT 'friends' NOT NULL;--> statement-breakpoint
ALTER TABLE "spaces" ADD COLUMN "page_token" text;--> statement-breakpoint
ALTER TABLE "spaces" ADD CONSTRAINT "spaces_page_token_unique" UNIQUE("page_token");