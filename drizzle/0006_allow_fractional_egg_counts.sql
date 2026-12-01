ALTER TABLE "livestock_activity" ALTER COLUMN "regular_eggs" SET DATA TYPE numeric(10, 2) USING "regular_eggs"::numeric(10, 2);--> statement-breakpoint
ALTER TABLE "livestock_activity" ALTER COLUMN "oversized_eggs" SET DATA TYPE numeric(10, 2) USING "oversized_eggs"::numeric(10, 2);--> statement-breakpoint
ALTER TABLE "livestock_activity" ALTER COLUMN "broken_eggs" SET DATA TYPE numeric(10, 2) USING "broken_eggs"::numeric(10, 2);
