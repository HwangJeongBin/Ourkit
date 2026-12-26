CREATE TABLE "deploys" (
	"version_id" text PRIMARY KEY NOT NULL,
	"sha" text NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "error_groups" (
	"fingerprint" text PRIMARY KEY NOT NULL,
	"where" text NOT NULL,
	"name" text NOT NULL,
	"message" text NOT NULL,
	"route" text,
	"frame" text,
	"count" integer NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"first_release" text NOT NULL,
	"last_release" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "incidents" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"rule" text NOT NULL,
	"severity" text NOT NULL,
	"status" text NOT NULL,
	"title" text NOT NULL,
	"detail" jsonb NOT NULL,
	"first_at" timestamp with time zone NOT NULL,
	"last_at" timestamp with time zone NOT NULL,
	"resolved_at" timestamp with time zone,
	"hits" integer NOT NULL,
	"reopened" integer DEFAULT 0 NOT NULL,
	"issue_number" integer,
	"notified_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "observe_runs" (
	"job" text PRIMARY KEY NOT NULL,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "request_stats" (
	"minute" timestamp with time zone NOT NULL,
	"route" text NOT NULL,
	"release" text NOT NULL,
	"total" integer NOT NULL,
	"s4xx" integer NOT NULL,
	"s5xx" integer NOT NULL,
	"s429" integer NOT NULL,
	"slow" integer NOT NULL,
	"ms_sum" bigint NOT NULL,
	CONSTRAINT "request_stats_minute_route_release_pk" PRIMARY KEY("minute","route","release")
);
--> statement-breakpoint
CREATE INDEX "deploys_first_seen_idx" ON "deploys" USING btree ("first_seen_at");--> statement-breakpoint
CREATE INDEX "error_groups_first_seen_idx" ON "error_groups" USING btree ("first_seen_at");--> statement-breakpoint
CREATE INDEX "error_groups_last_seen_idx" ON "error_groups" USING btree ("last_seen_at");--> statement-breakpoint
CREATE UNIQUE INDEX "incidents_open_key_idx" ON "incidents" USING btree ("key") WHERE "incidents"."status" = 'open';--> statement-breakpoint
CREATE INDEX "incidents_key_idx" ON "incidents" USING btree ("key","resolved_at");--> statement-breakpoint
CREATE INDEX "incidents_first_at_idx" ON "incidents" USING btree ("first_at");