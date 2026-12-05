CREATE TABLE "actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"project_id" uuid NOT NULL,
	"meeting_id" uuid,
	"title" text NOT NULL,
	"details" text,
	"owner_user_id" uuid,
	"owner_company_id" uuid,
	"due_date" date NOT NULL,
	"priority" text DEFAULT 'normal' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"close_note" text,
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	"created_by" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "actions_number_unique" UNIQUE("number"),
	CONSTRAINT "actions_status_chk" CHECK ("actions"."status" in ('open','done','cancelled')),
	CONSTRAINT "actions_priority_chk" CHECK ("actions"."priority" in ('normal','urgent')),
	CONSTRAINT "actions_owner_chk" CHECK (("actions"."owner_user_id" is not null) <> ("actions"."owner_company_id" is not null)),
	CONSTRAINT "actions_close_chk" CHECK ("actions"."status" = 'open' or "actions"."closed_at" is not null)
);
--> statement-breakpoint
CREATE TABLE "drawing_distributions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"revision_id" uuid NOT NULL,
	"recipient_user_id" uuid,
	"recipient_company_id" uuid,
	"recipient_name" text,
	"due_date" date NOT NULL,
	"sent_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"acknowledged_at" timestamp with time zone,
	"acknowledged_by" uuid,
	"ack_note" text,
	CONSTRAINT "drawing_distributions_recipient_chk" CHECK (("drawing_distributions"."recipient_user_id" is not null) <> ("drawing_distributions"."recipient_company_id" is not null)),
	CONSTRAINT "drawing_distributions_ack_chk" CHECK (("drawing_distributions"."acknowledged_at" is null) = ("drawing_distributions"."acknowledged_by" is null))
);
--> statement-breakpoint
CREATE TABLE "email_outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"to_email" text NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"kind" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text
);
--> statement-breakpoint
CREATE TABLE "file_links" (
	"file_id" uuid NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "file_links_file_id_entity_type_entity_id_pk" PRIMARY KEY("file_id","entity_type","entity_id")
);
--> statement-breakpoint
CREATE TABLE "files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid,
	"sha256" text NOT NULL,
	"original_name" text NOT NULL,
	"mime" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"storage_key" text NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "files_size_chk" CHECK ("files"."size_bytes" > 0)
);
--> statement-breakpoint
CREATE TABLE "login_challenges" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "meetings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"project_id" uuid NOT NULL,
	"type" text NOT NULL,
	"title" text NOT NULL,
	"meeting_date" date NOT NULL,
	"location" text,
	"attendees" text,
	"minutes" text DEFAULT '' NOT NULL,
	"next_meeting_date" date,
	"status" text DEFAULT 'draft' NOT NULL,
	"issued_at" timestamp with time zone,
	"issued_by" uuid,
	"created_by" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "meetings_number_unique" UNIQUE("number"),
	CONSTRAINT "meetings_type_chk" CHECK ("meetings"."type" in ('progress','coordination','design','safety','client','subcontractor','other')),
	CONSTRAINT "meetings_status_chk" CHECK ("meetings"."status" in ('draft','issued'))
);
--> statement-breakpoint
CREATE TABLE "site_queries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"project_id" uuid NOT NULL,
	"discipline" text NOT NULL,
	"subject" text NOT NULL,
	"question" text NOT NULL,
	"location" text,
	"blocked_activity" text,
	"priority" text DEFAULT 'normal' NOT NULL,
	"assignee_user_id" uuid,
	"assignee_company_id" uuid,
	"due_date" date NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"answer" text,
	"answered_by" uuid,
	"answered_at" timestamp with time zone,
	"rfi_id" uuid,
	"raised_by" uuid NOT NULL,
	"closed_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_queries_number_unique" UNIQUE("number"),
	CONSTRAINT "site_queries_status_chk" CHECK ("site_queries"."status" in ('open','answered','closed','escalated','cancelled')),
	CONSTRAINT "site_queries_priority_chk" CHECK ("site_queries"."priority" in ('normal','urgent')),
	CONSTRAINT "site_queries_owner_chk" CHECK (("site_queries"."assignee_user_id" is not null) <> ("site_queries"."assignee_company_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "site_query_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"query_id" uuid NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"note" text,
	"user_id" uuid NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "drawing_revisions" ADD COLUMN "file_id" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "totp_secret" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "totp_enabled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "totp_recovery_hashes" jsonb;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_alerts" text DEFAULT 'instant' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "actions" ADD CONSTRAINT "actions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "actions" ADD CONSTRAINT "actions_meeting_id_meetings_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."meetings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "actions" ADD CONSTRAINT "actions_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "actions" ADD CONSTRAINT "actions_owner_company_id_companies_id_fk" FOREIGN KEY ("owner_company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "actions" ADD CONSTRAINT "actions_closed_by_users_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "actions" ADD CONSTRAINT "actions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drawing_distributions" ADD CONSTRAINT "drawing_distributions_revision_id_drawing_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."drawing_revisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drawing_distributions" ADD CONSTRAINT "drawing_distributions_recipient_user_id_users_id_fk" FOREIGN KEY ("recipient_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drawing_distributions" ADD CONSTRAINT "drawing_distributions_recipient_company_id_companies_id_fk" FOREIGN KEY ("recipient_company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drawing_distributions" ADD CONSTRAINT "drawing_distributions_sent_by_users_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drawing_distributions" ADD CONSTRAINT "drawing_distributions_acknowledged_by_users_id_fk" FOREIGN KEY ("acknowledged_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "file_links" ADD CONSTRAINT "file_links_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "file_links" ADD CONSTRAINT "file_links_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "login_challenges" ADD CONSTRAINT "login_challenges_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_issued_by_users_id_fk" FOREIGN KEY ("issued_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_queries" ADD CONSTRAINT "site_queries_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_queries" ADD CONSTRAINT "site_queries_assignee_user_id_users_id_fk" FOREIGN KEY ("assignee_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_queries" ADD CONSTRAINT "site_queries_assignee_company_id_companies_id_fk" FOREIGN KEY ("assignee_company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_queries" ADD CONSTRAINT "site_queries_answered_by_users_id_fk" FOREIGN KEY ("answered_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_queries" ADD CONSTRAINT "site_queries_rfi_id_rfis_id_fk" FOREIGN KEY ("rfi_id") REFERENCES "public"."rfis"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_queries" ADD CONSTRAINT "site_queries_raised_by_users_id_fk" FOREIGN KEY ("raised_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_query_events" ADD CONSTRAINT "site_query_events_query_id_site_queries_id_fk" FOREIGN KEY ("query_id") REFERENCES "public"."site_queries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_query_events" ADD CONSTRAINT "site_query_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "actions_project_idx" ON "actions" USING btree ("project_id","status");--> statement-breakpoint
CREATE INDEX "actions_owner_idx" ON "actions" USING btree ("owner_user_id","status");--> statement-breakpoint
CREATE INDEX "drawing_distributions_rev_idx" ON "drawing_distributions" USING btree ("revision_id");--> statement-breakpoint
CREATE INDEX "drawing_distributions_user_idx" ON "drawing_distributions" USING btree ("recipient_user_id");--> statement-breakpoint
CREATE INDEX "email_outbox_pending_idx" ON "email_outbox" USING btree ("sent_at","created_at");--> statement-breakpoint
CREATE INDEX "file_links_entity_idx" ON "file_links" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "files_project_idx" ON "files" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "meetings_project_idx" ON "meetings" USING btree ("project_id","meeting_date");--> statement-breakpoint
CREATE INDEX "site_queries_project_idx" ON "site_queries" USING btree ("project_id","status");--> statement-breakpoint
CREATE INDEX "site_query_events_query_idx" ON "site_query_events" USING btree ("query_id");--> statement-breakpoint
ALTER TABLE "drawing_revisions" ADD CONSTRAINT "drawing_revisions_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Stored files, their links, query history and drawing distribution records are never edited or deleted
-- (a receipt is confirmed once; see the guard below).
CREATE TRIGGER files_append_only
  BEFORE UPDATE OR DELETE ON files
  FOR EACH ROW EXECUTE FUNCTION edge_forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER site_query_events_append_only
  BEFORE UPDATE OR DELETE ON site_query_events
  FOR EACH ROW EXECUTE FUNCTION edge_forbid_mutation();
--> statement-breakpoint
-- A distribution can only change once: from unconfirmed to confirmed. It is never deleted.
CREATE OR REPLACE FUNCTION edge_distribution_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'drawing_distributions is append-only' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.acknowledged_at IS NOT NULL
     OR NEW.revision_id <> OLD.revision_id
     OR NEW.recipient_user_id IS DISTINCT FROM OLD.recipient_user_id
     OR NEW.recipient_company_id IS DISTINCT FROM OLD.recipient_company_id
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'A drawing distribution can only be confirmed once' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER drawing_distributions_guard
  BEFORE UPDATE OR DELETE ON drawing_distributions
  FOR EACH ROW EXECUTE FUNCTION edge_distribution_guard();
--> statement-breakpoint
-- Issued minutes are locked: only draft minutes can be edited.
CREATE OR REPLACE FUNCTION edge_meeting_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'meetings cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status = 'issued' THEN
    RAISE EXCEPTION 'Issued minutes cannot be changed' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER meetings_issued_lock
  BEFORE UPDATE OR DELETE ON meetings
  FOR EACH ROW EXECUTE FUNCTION edge_meeting_guard();
