import { z } from "zod";

/**
 * The feature modules a school's plan can include. A permission belongs to
 * one module; when the school's plan doesn't include it, the permission is
 * off for everyone in that school (Module 3).
 */
export const MODULES = {
  people: "Students, staff and parents",
  academics: "Classes, sections and subjects",
  attendance: "Daily attendance",
  timetable: "Timetable and substitutions",
  syllabus: "Syllabus and pacing",
  homework: "Teacher daily log and homework",
  notices: "Notices and messages",
  requests: "Parent requests and leave",
  exams: "Exams and marks",
  report_cards: "Report cards",
  papers: "Question bank and exam papers",
  fees: "Fees and receipts",
  fee_recovery: "Fee reminders and recovery",
} as const;

export type ModuleKey = keyof typeof MODULES;
export const ModuleKey = z.enum(Object.keys(MODULES) as [ModuleKey, ...ModuleKey[]]);
export const MODULE_KEYS = Object.keys(MODULES) as ModuleKey[];
