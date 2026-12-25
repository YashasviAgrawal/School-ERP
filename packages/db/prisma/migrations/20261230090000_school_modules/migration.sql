-- A school's features can be chosen by hand in the console (new school, Change plan):
-- when custom_modules is not empty the school uses exactly those modules instead of
-- its plan's; empty, it follows the plan as before. The plan still sets the limits.
ALTER TABLE "schools" ADD COLUMN     "custom_modules" TEXT[] DEFAULT ARRAY[]::TEXT[];
