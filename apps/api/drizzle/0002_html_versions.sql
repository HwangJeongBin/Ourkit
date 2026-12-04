CREATE TABLE "app_html_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"app_id" uuid NOT NULL,
	"space_id" uuid NOT NULL,
	"html" "bytea" NOT NULL,
	"size" integer NOT NULL,
	"stored_size" integer NOT NULL,
	"sha256" text NOT NULL,
	"secrets" jsonb,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app_html_versions" ADD CONSTRAINT "app_html_versions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_html_versions" ADD CONSTRAINT "app_html_versions_app_space_fk" FOREIGN KEY ("app_id","space_id") REFERENCES "public"."apps"("id","space_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "app_html_versions_app_idx" ON "app_html_versions" USING btree ("app_id","created_at");--> statement-breakpoint
CREATE INDEX "app_html_versions_space_idx" ON "app_html_versions" USING btree ("space_id");