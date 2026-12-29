BEGIN;
ALTER TABLE "EventParticipation"
  ADD COLUMN "role" TEXT NOT NULL DEFAULT 'undecided',
  ADD COLUMN "plan" JSONB NOT NULL DEFAULT '{}';

CREATE TABLE "SeasonWeekend" (
  "userId" TEXT NOT NULL REFERENCES "CcUser"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "sunday" TEXT NOT NULL,
  PRIMARY KEY ("userId", "sunday")
);
COMMIT;
