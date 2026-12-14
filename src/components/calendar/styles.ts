import { CalendarHeart, CalendarX2, ClipboardList, FileText, PartyPopper, Users, type LucideIcon } from "lucide-react";

export type CalType = "holiday" | "event" | "ptm" | "exam" | "test";

/** One colour per kind of calendar item, used in every app. */
export const TYPE_STYLE: Record<CalType, { label: string; plural: string; icon: LucideIcon; dot: string; chip: string; soft: string }> = {
  holiday: {
    label: "Holiday",
    plural: "Holidays",
    icon: CalendarX2,
    dot: "bg-rose-500",
    chip: "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/30",
    soft: "bg-rose-50/70 dark:bg-rose-500/10",
  },
  event: {
    label: "Event",
    plural: "Events",
    icon: PartyPopper,
    dot: "bg-violet-500",
    chip: "bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:ring-violet-500/30",
    soft: "bg-violet-50/70 dark:bg-violet-500/10",
  },
  ptm: {
    label: "PTM",
    plural: "PTMs",
    icon: Users,
    dot: "bg-amber-500",
    chip: "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30",
    soft: "bg-amber-50/70 dark:bg-amber-500/10",
  },
  exam: {
    label: "Exam",
    plural: "Exams",
    icon: FileText,
    dot: "bg-sky-500",
    chip: "bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/30",
    soft: "bg-sky-50/70 dark:bg-sky-500/10",
  },
  test: {
    label: "Class test",
    plural: "Class tests",
    icon: ClipboardList,
    dot: "bg-teal-500",
    chip: "bg-teal-50 text-teal-700 ring-1 ring-inset ring-teal-200 dark:bg-teal-500/15 dark:text-teal-300 dark:ring-teal-500/30",
    soft: "bg-teal-50/70 dark:bg-teal-500/10",
  },
};

export const PTM_ICON = CalendarHeart;

export type Status = "present" | "absent" | "late" | "leave";

/** Attendance colours: green present, red absent, amber late, blue leave. */
export const STATUS_STYLE: Record<Status, { label: string; short: string; pill: string; cell: string; dot: string; row: string }> = {
  present: {
    label: "Present",
    short: "P",
    pill: "bg-success-soft text-success",
    cell: "bg-success text-white",
    dot: "bg-success",
    row: "",
  },
  absent: {
    label: "Absent",
    short: "A",
    pill: "bg-danger text-white",
    cell: "bg-danger text-white",
    dot: "bg-danger",
    row: "bg-danger-soft/60",
  },
  late: {
    label: "Late",
    short: "L",
    pill: "bg-warning text-white",
    cell: "bg-warning text-white",
    dot: "bg-warning",
    row: "bg-warning-soft/60",
  },
  leave: {
    label: "Leave",
    short: "LV",
    pill: "bg-info text-white",
    cell: "bg-info text-white",
    dot: "bg-info",
    row: "bg-info-soft/60",
  },
};

export const NEXT_STATUS: Record<Status, Status> = { present: "absent", absent: "late", late: "leave", leave: "present" };
