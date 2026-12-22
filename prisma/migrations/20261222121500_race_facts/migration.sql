-- Typed, reviewed numeric facts only. Never import legacy prices or route files.
ALTER TABLE "Event" ADD COLUMN "raceFacts" JSONB;
