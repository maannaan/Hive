CREATE TYPE "public"."context_item_status" AS ENUM('active', 'deleted', 'revoked');--> statement-breakpoint
CREATE TYPE "public"."context_item_type" AS ENUM('workspace_metadata', 'file_inventory', 'git_status', 'document', 'config');--> statement-breakpoint
CREATE TYPE "public"."sync_run_status" AS ENUM('previewed', 'approved', 'succeeded', 'failed', 'partial');--> statement-breakpoint
CREATE TABLE "workspace_context_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"item_type" "context_item_type" NOT NULL,
	"relative_path" text,
	"content_hash" text NOT NULL,
	"mime_or_kind" text,
	"byte_size" integer,
	"content_text" text,
	"permission_scope" jsonb NOT NULL,
	"status" "context_item_status" DEFAULT 'active' NOT NULL,
	"connector_version" text,
	"item_key" text NOT NULL,
	"captured_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workspace_sync_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"status" "sync_run_status" DEFAULT 'previewed' NOT NULL,
	"manifest_hash" text NOT NULL,
	"permission_scope" jsonb NOT NULL,
	"approval_token_hash" text,
	"approval_expires_at" timestamp with time zone,
	"approval_used_at" timestamp with time zone,
	"scan_complete_at" timestamp with time zone,
	"item_counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"preview_items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"error_summary" text,
	"connector_version" text,
	"local_root_name" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "local_root_name" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "last_sync_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "connector_version" text;--> statement-breakpoint
ALTER TABLE "workspace_context_items" ADD CONSTRAINT "workspace_context_items_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_context_items" ADD CONSTRAINT "workspace_context_items_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_context_items" ADD CONSTRAINT "workspace_context_items_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_sync_runs" ADD CONSTRAINT "workspace_sync_runs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_sync_runs" ADD CONSTRAINT "workspace_sync_runs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_sync_runs" ADD CONSTRAINT "workspace_sync_runs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_context_items_workspace_item_key_uidx" ON "workspace_context_items" USING btree ("workspace_id","item_key");--> statement-breakpoint
CREATE INDEX "workspace_context_items_project_id_idx" ON "workspace_context_items" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "workspace_context_items_workspace_id_idx" ON "workspace_context_items" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "workspace_context_items_content_hash_idx" ON "workspace_context_items" USING btree ("content_hash");--> statement-breakpoint
CREATE INDEX "workspace_context_items_status_idx" ON "workspace_context_items" USING btree ("status");--> statement-breakpoint
CREATE INDEX "workspace_sync_runs_workspace_id_idx" ON "workspace_sync_runs" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "workspace_sync_runs_status_idx" ON "workspace_sync_runs" USING btree ("status");