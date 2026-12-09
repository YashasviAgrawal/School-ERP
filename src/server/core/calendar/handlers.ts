import { on } from "@/server/core/events/bus";
import { placeSourcedItem, removeSourcedItem } from "./index";

/** Doc: TestScheduled → "Test shown on the section's calendar". */
on("TestScheduled", "calendar.placeTest", async ({ tx, schoolId }, { assessmentId, sectionId, date, title }) => {
  await placeSourcedItem(tx, schoolId, { source: "test", sourceId: assessmentId, type: "test", title, date, sectionIds: [sectionId] });
});

on("TestCancelled", "calendar.removeTest", async ({ tx, schoolId }, { assessmentId }) => {
  await removeSourcedItem(tx, schoolId, "test", assessmentId);
});

/** Doc: DateSheetPublished → "Papers on the calendar". Raised again when the date sheet changes. */
on("DateSheetPublished", "calendar.placePapers", async ({ tx, schoolId }, { papers, removedPaperIds }) => {
  for (const id of removedPaperIds) await removeSourcedItem(tx, schoolId, "exam", id);
  for (const p of papers)
    await placeSourcedItem(tx, schoolId, {
      source: "exam",
      sourceId: p.paperId,
      type: "exam",
      title: p.title,
      date: p.date,
      startTime: p.startTime,
      endTime: p.endTime,
      sectionIds: p.sectionIds,
    });
});
