import { z } from "zod";
import { op } from "./define";
import { Uuid } from "./common";

/** /api/admin/v1: the school admin panel (one school). The panel itself uses server actions; this surface is for integrations. */
export const adminBodies = {
  publishResults: z.object({ sectionIds: z.array(z.uuid()).optional().describe("Only these sections; all that are ready when left out") }),
};

export const adminOps = [
  op({
    id: "publishExamResults",
    method: "post",
    path: "/exams/{examId}/results/publish",
    tag: "Exams",
    summary: "Publish an exam's results",
    description: "Publishes the sections whose marks are all in (and checked, when the school checks marks). Parents are notified and report cards become available.",
    params: { examId: Uuid },
    body: adminBodies.publishResults,
    idempotent: true,
    response: z.object({
      sections: z.array(z.string()).describe("Sections published now, e.g. 7-B"),
      papers: z.number().int(),
      remaining: z.array(z.string()).describe("Sections still waiting for marks"),
    }),
    errors: [401, 403, 404, 409, 422],
  }),
];
