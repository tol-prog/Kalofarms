ALTER TABLE "livestock_activity" ALTER COLUMN "regular_eggs" SET DATA TYPE integer USING ROUND("regular_eggs")::integer;--> statement-breakpoint
ALTER TABLE "livestock_activity" ALTER COLUMN "oversized_eggs" SET DATA TYPE integer USING ROUND("oversized_eggs")::integer;--> statement-breakpoint
ALTER TABLE "livestock_activity" ALTER COLUMN "broken_eggs" SET DATA TYPE integer USING ROUND("broken_eggs")::integer;
