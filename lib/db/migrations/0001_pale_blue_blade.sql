CREATE TABLE "founder_memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"stripe_subscription_id" text NOT NULL,
	"stripe_session_id" text NOT NULL,
	"price_cents" integer NOT NULL,
	"tier" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"ended_at" timestamp,
	CONSTRAINT "founder_memberships_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "reading_analytics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"reading_id" text NOT NULL,
	"event_type" text NOT NULL,
	"topic" text NOT NULL,
	"membership_plan" text,
	"used_membership_allowance" boolean,
	"used_purchased_credit" boolean,
	"source" text,
	"feedback_rating" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
