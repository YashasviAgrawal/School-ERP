import { addDays, shortDay } from "../attendance/shared";

/** "due today", "due tomorrow", "due Fri, 18 Dec", "was due Mon, 14 Dec" */
export function dueLabel(due: string, today: string) {
  if (due === today) return "due today";
  if (due === addDays(today, 1)) return "due tomorrow";
  return due < today ? `was due ${shortDay(due)}` : `due ${shortDay(due)}`;
}
