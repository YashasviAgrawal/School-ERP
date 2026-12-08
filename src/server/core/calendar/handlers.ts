import { on } from "@/server/core/events/bus";
import { placeSourcedItem } from "./index";

/** Doc: TestScheduled → "Test shown on the section's calendar". */
on("TestScheduled", "calendar.placeTest", async ({ tx, schoolId }, { assessmentId, sectionId, date, title }) => {
  await placeSourcedItem(tx, schoolId, { source: "test", sourceId: assessmentId, type: "test", title, date, sectionIds: [sectionId] });
});
