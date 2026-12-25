ALTER TYPE "public"."question_status" ADD VALUE 'skipped';--> statement-breakpoint
ALTER TABLE "game_questions" ADD COLUMN "poster_path" text;--> statement-breakpoint
ALTER TABLE "game_questions" ADD COLUMN "hint" text;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "remaining_ms" integer DEFAULT 180000 NOT NULL;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "timer_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "puzzles" ADD COLUMN "poster_path" text;--> statement-breakpoint
ALTER TABLE "puzzles" ADD COLUMN "hint" text;