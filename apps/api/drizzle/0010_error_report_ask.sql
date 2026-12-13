ALTER TABLE "error_reports" ALTER COLUMN "html" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "error_reports" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "error_reports" ADD COLUMN "step" text;--> statement-breakpoint
ALTER TABLE "error_reports" ADD COLUMN "comment" text;