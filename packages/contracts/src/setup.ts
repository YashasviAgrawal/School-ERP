import { z } from "zod";

/**
 * The admin dashboard's set-up checklist (the design's "Stage 2: school setup
 * checklist"): each step ticks itself from the school's own data. Steps marked
 * required come before parents and teachers are invited.
 */
export const SETUP_STEPS = ["year", "classes", "subjects", "staff", "students", "teachers", "timetable", "calendar", "live"] as const;
export const SetupStepKey = z.enum(SETUP_STEPS);
export type SetupStepKey = z.infer<typeof SetupStepKey>;

export const SetupStep = z.object({
  key: SetupStepKey,
  label: z.string(),
  required: z.boolean(),
  done: z.boolean(),
  /** what is there, or what is missing ("2 classes have no subjects: Class 9, Class 10") */
  detail: z.string(),
  /** the admin page that does it; null for the platform team's step */
  href: z.string().nullable(),
  /** opening that page needs this permission */
  permission: z.string().nullable(),
});
export type SetupStep = z.infer<typeof SetupStep>;

export const SetupChecklist = z.object({
  steps: z.array(SetupStep),
  done: z.number().int(),
  total: z.number().int(),
  /** required steps still to do */
  requiredLeft: z.number().int(),
});
export type SetupChecklist = z.infer<typeof SetupChecklist>;
