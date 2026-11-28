CREATE TYPE "public"."project_share_status" AS ENUM('active', 'removed', 'stale');--> statement-breakpoint
CREATE TABLE "project_context_shares" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"source_workspace_id" uuid NOT NULL,
	"source_context_item_id" uuid NOT NULL,
	"item_type" "context_item_type" NOT NULL,
	"source_item_key" text NOT NULL,
	"relative_path" text,
	"content_hash" text NOT NULL,
	"status" "project_share_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workspaces" ALTER COLUMN "permissions" SET DEFAULT '{"shareContext":false,"shareFiles":false,"shareCommands":false,"allowInboundSync":false,"shareToProject":false}'::jsonb;--> statement-breakpoint
ALTER TABLE "project_context_shares" ADD CONSTRAINT "project_context_shares_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_context_shares" ADD CONSTRAINT "project_context_shares_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_context_shares" ADD CONSTRAINT "project_context_shares_source_workspace_id_workspaces_id_fk" FOREIGN KEY ("source_workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_context_shares" ADD CONSTRAINT "project_context_shares_source_context_item_id_workspace_context_items_id_fk" FOREIGN KEY ("source_context_item_id") REFERENCES "public"."workspace_context_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "project_context_shares_project_source_uidx" ON "project_context_shares" USING btree ("project_id","source_context_item_id");--> statement-breakpoint
CREATE INDEX "project_context_shares_project_id_idx" ON "project_context_shares" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "project_context_shares_workspace_id_idx" ON "project_context_shares" USING btree ("source_workspace_id");--> statement-breakpoint
CREATE INDEX "project_context_shares_status_idx" ON "project_context_shares" USING btree ("status");