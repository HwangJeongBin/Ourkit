CREATE TABLE "app_editors" (
	"app_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_editors_app_id_user_id_pk" PRIMARY KEY("app_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "app_kv" (
	"app_id" uuid NOT NULL,
	"space_id" uuid NOT NULL,
	"owner_kind" text NOT NULL,
	"owner_id" text NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_kv_app_id_owner_kind_owner_id_key_pk" PRIMARY KEY("app_id","owner_kind","owner_id","key")
);
--> statement-breakpoint
CREATE TABLE "app_links" (
	"app_id" uuid PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"generation" integer DEFAULT 1 NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"visibility" text DEFAULT 'group' NOT NULL,
	"nickname_mode" text NOT NULL,
	"level" text DEFAULT 'view' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_links_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "app_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"app_id" uuid NOT NULL,
	"space_id" uuid NOT NULL,
	"collection" text NOT NULL,
	"author_user_id" uuid,
	"author_participant_id" uuid,
	"data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "app_records_one_author" CHECK (num_nonnulls("app_records"."author_user_id", "app_records"."author_participant_id") <= 1)
);
--> statement-breakpoint
CREATE TABLE "apps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"space_id" uuid NOT NULL,
	"creator_id" uuid NOT NULL,
	"template_id" text,
	"engine" text NOT NULL,
	"title" text NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"private_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "apps_id_space" UNIQUE("id","space_id")
);
--> statement-breakpoint
CREATE TABLE "link_participants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"app_id" uuid NOT NULL,
	"generation" integer NOT NULL,
	"secret_hash" text NOT NULL,
	"nickname" text,
	"seq" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "link_participants_secret_hash_unique" UNIQUE("secret_hash"),
	CONSTRAINT "link_participants_app_seq" UNIQUE("app_id","seq")
);
--> statement-breakpoint
ALTER TABLE "app_editors" ADD CONSTRAINT "app_editors_app_id_apps_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."apps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_editors" ADD CONSTRAINT "app_editors_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_kv" ADD CONSTRAINT "app_kv_app_space_fk" FOREIGN KEY ("app_id","space_id") REFERENCES "public"."apps"("id","space_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_links" ADD CONSTRAINT "app_links_app_id_apps_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."apps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_records" ADD CONSTRAINT "app_records_author_user_id_users_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_records" ADD CONSTRAINT "app_records_author_participant_id_link_participants_id_fk" FOREIGN KEY ("author_participant_id") REFERENCES "public"."link_participants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_records" ADD CONSTRAINT "app_records_app_space_fk" FOREIGN KEY ("app_id","space_id") REFERENCES "public"."apps"("id","space_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "apps" ADD CONSTRAINT "apps_space_id_spaces_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "apps" ADD CONSTRAINT "apps_creator_id_users_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_participants" ADD CONSTRAINT "link_participants_app_id_apps_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."apps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "app_records_list_idx" ON "app_records" USING btree ("app_id","collection","updated_at","id");--> statement-breakpoint
CREATE INDEX "apps_space_idx" ON "apps" USING btree ("space_id");