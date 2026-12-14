CREATE TABLE "store_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_id" uuid NOT NULL,
	"source_app_id" uuid,
	"status" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"emoji" text NOT NULL,
	"category" text NOT NULL,
	"nick" text NOT NULL,
	"theme" jsonb NOT NULL,
	"html" "bytea",
	"size" integer,
	"sha256" text,
	"version" integer DEFAULT 0 NOT NULL,
	"pending_html" "bytea",
	"pending_size" integer,
	"pending_sha256" text,
	"pending_meta" jsonb,
	"pending_at" timestamp with time zone,
	"thumb_key" text,
	"result" text,
	"result_reason" text,
	"result_at" timestamp with time zone,
	"result_seen_at" timestamp with time zone,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "store_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"detail" text,
	"reporter_kind" text NOT NULL,
	"reporter_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "store_items" ADD CONSTRAINT "store_items_creator_id_users_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_items" ADD CONSTRAINT "store_items_source_app_id_apps_id_fk" FOREIGN KEY ("source_app_id") REFERENCES "public"."apps"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_reports" ADD CONSTRAINT "store_reports_item_id_store_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."store_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_items_creator_idx" ON "store_items" USING btree ("creator_id");--> statement-breakpoint
CREATE INDEX "store_items_status_idx" ON "store_items" USING btree ("status");--> statement-breakpoint
CREATE INDEX "store_items_source_idx" ON "store_items" USING btree ("source_app_id");--> statement-breakpoint
CREATE INDEX "store_reports_item_idx" ON "store_reports" USING btree ("item_id","created_at");