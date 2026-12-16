CREATE TYPE "public"."action_draft_status" AS ENUM('pending', 'written');--> statement-breakpoint
CREATE TABLE "action_approvals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" uuid,
	"workspace_id" uuid,
	"plan_id" uuid NOT NULL,
	"step_key" text NOT NULL,
	"capability" text NOT NULL,
	"requested_by_user_id" uuid NOT NULL,
	"input_digest" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "action_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"approval_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"step_key" text NOT NULL,
	"status" "action_draft_status" NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "action_approvals" ADD CONSTRAINT "action_approvals_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_approvals" ADD CONSTRAINT "action_approvals_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_approvals" ADD CONSTRAINT "action_approvals_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_approvals" ADD CONSTRAINT "action_approvals_plan_id_context_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."context_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_approvals" ADD CONSTRAINT "action_approvals_requested_by_user_id_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_drafts" ADD CONSTRAINT "action_drafts_approval_id_action_approvals_id_fk" FOREIGN KEY ("approval_id") REFERENCES "public"."action_approvals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_drafts" ADD CONSTRAINT "action_drafts_plan_id_context_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."context_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "action_approvals_plan_id_idx" ON "action_approvals" USING btree ("plan_id");--> statement-breakpoint
CREATE INDEX "action_approvals_project_id_idx" ON "action_approvals" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "action_drafts_approval_id_uidx" ON "action_drafts" USING btree ("approval_id");--> statement-breakpoint
CREATE INDEX "action_drafts_plan_id_idx" ON "action_drafts" USING btree ("plan_id");