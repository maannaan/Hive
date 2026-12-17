CREATE TYPE "public"."context_plan_risk" AS ENUM('low', 'medium', 'high');--> statement-breakpoint
CREATE TYPE "public"."context_plan_status" AS ENUM('proposed', 'uncertain');--> statement-breakpoint
CREATE TABLE "context_plan_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"step_key" text NOT NULL,
	"title" text NOT NULL,
	"capability" text NOT NULL,
	"depends_on" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"risk" "context_plan_risk" NOT NULL,
	"acceptance_check" text NOT NULL,
	"context_item_ids" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "context_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" uuid,
	"workspace_id" uuid,
	"created_by_user_id" uuid NOT NULL,
	"status" "context_plan_status" NOT NULL,
	"goal" text NOT NULL,
	"risk" "context_plan_risk" NOT NULL,
	"pack_item_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "context_plan_steps" ADD CONSTRAINT "context_plan_steps_plan_id_context_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."context_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "context_plans" ADD CONSTRAINT "context_plans_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "context_plans" ADD CONSTRAINT "context_plans_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "context_plans" ADD CONSTRAINT "context_plans_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "context_plans" ADD CONSTRAINT "context_plans_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "context_plan_steps_plan_key_uidx" ON "context_plan_steps" USING btree ("plan_id","step_key");--> statement-breakpoint
CREATE INDEX "context_plan_steps_plan_id_idx" ON "context_plan_steps" USING btree ("plan_id");--> statement-breakpoint
CREATE INDEX "context_plans_project_id_idx" ON "context_plans" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "context_plans_workspace_id_idx" ON "context_plans" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "context_plans_organization_id_idx" ON "context_plans" USING btree ("organization_id");