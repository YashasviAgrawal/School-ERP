import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { INestApplication } from "@nestjs/common";
import { MODULES } from "@erp/contracts";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SENTENCES, WORDS } from "../src/common/hindi";
import { hindiError, inHindi, langOf } from "../src/common/speak";
import { startApp } from "./app";
import { readContractMessages, readErrors } from "./error-sentences";

const API = join(__dirname, "../src");
const CONTRACTS = join(__dirname, "../../../packages/contracts/src");

/**
 * Files whose answers a parent, a student or a teacher can meet in the app
 * (signing in, the register, requests, linking a child, notices, the daily log
 * and the diary, marks and class tests, report cards, files, privacy, their own
 * profile, paying fees, the calendar, an old app). Every sentence in them has
 * Hindi. The admin panel and the console are in English, so their own files
 * aren't listed.
 */
const APP_FACING = [
  "auth/auth.guard.ts",
  "auth/auth.service.ts",
  "auth/app-clients.ts",
  "auth/sessions.ts",
  "auth/limits.ts",
  "auth/access.ts",
  "attendance/attendance.service.ts",
  "attendance/periods.service.ts",
  "attendance/attendance.controller.ts",
  "requests/requests.service.ts",
  "link-child/link-child.service.ts",
  "notices/notices.service.ts",
  "syllabus/lessons.service.ts",
  "exams/exams.service.ts",
  "exams/class-tests.service.ts",
  "exams/report-cards.service.ts",
  "files/files.service.ts",
  "privacy/privacy.service.ts",
  "people/staff.service.ts",
  "people/student-sign-in.ts",
  "fees/payments.service.ts",
  "fees/gateway.ts",
  "fees/common.ts",
  "calendar/calendar.service.ts",
  "common/errors.ts",
  "common/zod.pipe.ts",
  "common/idempotency.ts",
  "app-releases/app-releases.controller.ts",
  "app-releases/app-releases.service.ts",
];

/** The checks on what the app sends (sign-in, requests, linking a child, the register, the diary, notices, privacy, marks, tests). */
const APP_INPUTS = ["auth.ts", "requests.ts", "link-child.ts", "attendance.ts", "syllabus.ts", "notices.ts", "privacy.ts", "exams.ts", "class-tests.ts"];

/**
 * Messages the scanner can't read, because the sentence is in a variable or a
 * function elsewhere. Each says where its sentences are, and those must have
 * Hindi and still be in that file (so a changed sentence is noticed). "generic":
 * a Hindi user gets the code's own meaning (common/speak.ts).
 */
const BY_HAND: { file: string; starts: string; from?: string; sentences?: string[]; generic?: string }[] = [
  { file: "auth/auth.guard.ts", starts: "MODULES[module]", generic: "every module's name is a word (checked below)" },
  { file: "auth/auth.guard.ts", starts: "describe(", generic: "a permission's description: the generic 'no permission' line" },
  { file: "requests/requests.service.ts", starts: "what", generic: "Student or Request, both words" },
  {
    file: "requests/requests.service.ts",
    starts: "problem",
    from: "../../../packages/contracts/src/requests.ts",
    sentences: [
      "Say what it should be.",
      "Write the full name (2 to 80 characters).",
      "Pick the date of birth.",
      "Pick boy, girl or other.",
      "Pick a blood group.",
      "Keep the address under 300 characters.",
      "Keep it under 500 characters.",
    ],
  },
  {
    file: "syllabus/lessons.service.ts",
    starts: "st.reason",
    from: "timetable/calendar.ts",
    sentences: ["Outside the {} academic year", "{} is not a school day", "This day hasn't come yet"],
  },
  {
    file: "exams/exams.service.ts",
    starts: "view.lockedBecause",
    sentences: [
      'The results are out. Changing a mark now needs "Change marks after publishing".',
      "Checked by {}. The office releases the marks to families.",
      "Checked by {}. To change a mark, it needs to be sent back first.",
      "Submitted. The office releases the marks to families; if they are sent back, they can be changed again.",
      "Submitted for checking. If it is sent back, the marks can be changed again.",
      "Marks can be entered from {}, the day of the {}.",
      "Only {}'s teacher for {} enters these marks.",
      "These marks can't be changed.",
    ],
  },
  {
    file: "exams/exams.service.ts",
    starts: "problems[0]",
    sentences: ["Enter marks or AB/EX, not both.", "{}'s {} is more than the paper's {}.", "Use at most two decimal places."],
  },
  { file: "privacy/privacy.service.ts", starts: "blocked", generic: "erasing a child's details is the admin panel's (blockErase)" },
  { file: "common/errors.ts", starts: "message", generic: "the helpers themselves" },
  { file: "common/zod.pipe.ts", starts: "`${where}", generic: "the form's own sentence is said, from details (hindiError)" },
];

/** A sentence with {} for values, found in a source file where it is written with ${…}. */
function writtenIn(file: string, sentence: string) {
  const src = readFileSync(join(API, file), "utf8");
  const re = new RegExp(
    sentence
      .split("{}")
      .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("\\$\\{[^`]*?\\}"),
  );
  return re.test(src);
}

describe("Hindi for every answer the app can get", () => {
  const found = APP_FACING.flatMap((f) => readErrors(API, f));

  it("reads the files (a sanity check on the scanner)", () => {
    expect(found.filter((x) => x.kind === "sentence").length).toBeGreaterThan(150);
    expect(found.some((x) => x.kind === "word" && x.text === "Student")).toBe(true);
  });

  it("has Hindi for each sentence in the app-facing files", () => {
    const missing = found
      .filter((x) => x.kind === "sentence" && SENTENCES[x.text] === undefined)
      .map((x) => `${x.file}: ${x.kind === "sentence" ? x.text : ""}`);
    expect(missing, "add each to SENTENCES in src/common/hindi.ts").toEqual([]);
  });

  it("has a word for what wasn't found, what someone may not do, and each module; or the whole sentence when it has values", () => {
    const wrap = {
      notFound: (t: string) => `${t} not found.`,
      forbidden: (t: string) => `You don't have permission to ${t}.`,
      moduleOff: (t: string) => `${t} isn't part of your school's plan.`,
    };
    const missing = found.flatMap((x) => {
      if (x.kind !== "word") return [];
      if (x.template) return SENTENCES[wrap[x.of](x.text)] === undefined ? [`${x.file}: ${wrap[x.of](x.text)}`] : [];
      return WORDS[x.text] === undefined ? [`${x.file}: ${x.of}("${x.text}")`] : [];
    });
    expect(missing).toEqual([]);
    expect(Object.values(MODULES).filter((m) => WORDS[m] === undefined)).toEqual([]);
  });

  it("knows where each message it can't read gets its sentences", () => {
    const unknown = found.filter((x) => x.kind === "unreadable" && !BY_HAND.some((b) => b.file === x.file && x.src.startsWith(b.starts)));
    expect(
      unknown.map((x) => (x.kind === "unreadable" ? `${x.file}: ${x.call}(${x.src})` : "")),
      "split it into whole sentences, or list it in BY_HAND",
    ).toEqual([]);
    for (const b of BY_HAND) {
      expect(
        found.some((x) => x.kind === "unreadable" && x.file === b.file && x.src.startsWith(b.starts)),
        `${b.file} ${b.starts} is no longer there`,
      ).toBe(true);
      for (const s of b.sentences ?? []) {
        expect(SENTENCES[s], s).toBeDefined();
        expect(writtenIn(b.from ?? b.file, s), `"${s}" is no longer in ${b.from ?? b.file}`).toBe(true);
      }
    }
  });

  it("has Hindi for each check on what the app sends", () => {
    const missing = APP_INPUTS.flatMap((f) =>
      readContractMessages(CONTRACTS, f)
        .filter((m) => SENTENCES[m] === undefined)
        .map((m) => `${f}: ${m}`),
    );
    expect(missing).toEqual([]);
  });

  it("writes each value of a sentence into its Hindi, and nothing else", () => {
    for (const [en, hi] of Object.entries(SENTENCES)) {
      const n = en.split("{}").length - 1;
      const used = [...hi.matchAll(/\{w?(\d)\}/g)].map((m) => Number(m[1]));
      expect(
        used.every((i) => i < n),
        `${en} → ${hi}`,
      ).toBe(true);
      expect(hi, en).not.toMatch(/\{\}/);
      expect(hi, en).toMatch(/[\u0900-\u097F]/);
    }
  });
});

describe("saying an answer in Hindi", () => {
  it("reads who wants Hindi from Accept-Language", () => {
    expect(langOf("hi")).toBe("hi");
    expect(langOf("hi-IN,en;q=0.8")).toBe("hi");
    expect(langOf(["hi"])).toBe("hi");
    expect(langOf("en-IN,hi;q=0.9")).toBe("en");
    expect(langOf("hit")).toBe("en");
    expect(langOf(undefined)).toBe("en");
  });

  it("says a sentence, with its values in the Hindi order", () => {
    expect(inHindi("Please sign in again.")).toBe("कृपया फिर से साइन इन करें।");
    expect(inHindi("Please wait 27 seconds before asking for another code.")).toBe("दूसरा कोड मँगाने से पहले 27 सेकंड रुकें।");
    expect(inHindi("A student has 45 in Aarav Gupta, so the paper can't be out of fewer marks.")).toBe(
      "एक छात्र के Aarav Gupta में 45 अंक हैं, इसलिए पेपर इससे कम अंकों का नहीं हो सकता।",
    );
    expect(inHindi("That code is wrong. 1 try left.")).toBe("कोड गलत है। 1 बार और कोशिश कर सकते हैं।");
    expect(inHindi("Nothing like this was ever said.")).toBeNull();
  });

  it("keeps a name with a title's full stop in it whole (St. Anthony's, Dr. Rao)", () => {
    expect(inHindi("This number is not registered with St. Anthony's Public School. Please contact the school office.")).toBe(
      "यह नंबर St. Anthony's Public School में दर्ज नहीं है। कृपया स्कूल ऑफ़िस से संपर्क करें।",
    );
    // a value still can't run across two sentences
    expect(inHindi("This number is not registered with Green Valley. Call us. Please contact the school office.")).toBeNull();
  });

  it("says the words inside a sentence, and a phrase inside a sentence", () => {
    expect(inHindi("Student not found.")).toBe("छात्र का रिकॉर्ड नहीं मिला।");
    expect(inHindi("This leave application is already approved.")).toBe("यह छुट्टी का आवेदन पहले से मंज़ूर है।");
    expect(inHindi("A question can't be approved.")).toBe("सवाल मंज़ूर नहीं किया जा सकता।");
    expect(inHindi("That mobile number and password don't match.")).toBe("यह मोबाइल नंबर और पासवर्ड मेल नहीं खाते।");
    expect(inHindi("Attendance can't be marked on this day: Sunday is not a school day.")).toBe("इस दिन हाज़िरी नहीं लग सकती: रविवार स्कूल का दिन नहीं है।");
    // a holiday's name is the school's own, said as written
    expect(inHindi("Attendance can't be marked on this day: Diwali.")).toBe("इस दिन हाज़िरी नहीं लग सकती: Diwali।");
    // the specific sentence wins over "You don't have permission to {}."
    expect(inHindi("You don't have permission to mark 6 A's attendance (only its class teacher can).")).toBe(
      "आप 6 A की हाज़िरी नहीं लगा सकते (यह केवल उसके कक्षा शिक्षक लगा सकते हैं)।",
    );
  });

  it("doesn't put an English phrase into a Hindi sentence", () => {
    // {w0}: the value must be said in Hindi; an unknown one leaves the sentence without Hindi
    expect(inHindi("You don't have permission to rename the moon.")).toBeNull();
    expect(inHindi("Gizmo not found.")).toBeNull();
  });

  it("answers a form's check with its own sentence, and falls back to the code's meaning", () => {
    const form = hindiError({
      code: "VALIDATION_FAILED",
      message: "details: Say why your child will be away.",
      details: [{ path: "details", message: "Say why your child will be away." }],
    });
    expect(form.message).toBe("बताएँ कि आपका बच्चा क्यों नहीं आएगा।");
    expect(form.details).toEqual([{ path: "details", message: "बताएँ कि आपका बच्चा क्यों नहीं आएगा।" }]);
    // zod's own wording, which no one wrote for people
    expect(hindiError({ code: "VALIDATION_FAILED", message: "phone: Invalid input", details: [{ path: "phone", message: "Invalid input" }] }).message).toBe(
      "कुछ जानकारी छूट गई है या सही नहीं है।",
    );
    expect(hindiError({ code: "FORBIDDEN", message: "You don't have permission to rename the moon." }).message).toBe("आपको यह करने की अनुमति नहीं है।");
    expect(hindiError({ code: "NOT_FOUND", message: "Cannot GET /api/v2/nowhere" }).message).toBe("यह रिकॉर्ड नहीं मिला।");
    // a conflict with no Hindi keeps its English, which says more than a generic line
    expect(hindiError({ code: "SOMETHING_NEW", message: "A brand new rule." }).message).toBe("A brand new rule.");
    const marks = hindiError({
      code: "VALIDATION_FAILED",
      message: "Enter marks or AB/EX, not both.",
      details: { fields: { "marks.0.value": "Enter marks or AB/EX, not both." } },
    });
    expect(marks).toMatchObject({ message: "अंक या AB/EX लिखें, दोनों नहीं।", details: { fields: { "marks.0.value": "अंक या AB/EX लिखें, दोनों नहीं।" } } });
  });
});

describe("the API answers in the app's language", () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await startApp();
  });
  afterAll(() => app?.close());

  it("in Hindi when the app asks for it, in English otherwise", async () => {
    const hi = await request(app.getHttpServer()).get("/api/v2/auth/me").set("Accept-Language", "hi-IN");
    expect(hi.status).toBe(401);
    expect(hi.body.error).toMatchObject({ code: "UNAUTHENTICATED", message: "कृपया फिर से साइन इन करें।" });
    const en = await request(app.getHttpServer()).get("/api/v2/auth/me");
    expect(en.body.error.message).toBe("Please sign in again.");
  });

  it("says a form's check and a wrong password in Hindi", async () => {
    const form = await request(app.getHttpServer())
      .post("/api/v2/auth/password")
      .set("Accept-Language", "hi")
      .set("x-client", "mobile")
      .send({ identifier: "a", password: "x" });
    expect(form.status).toBe(422);
    expect(form.body.error.message).toBe("अपना ईमेल या मोबाइल नंबर डालें।");
    const wrong = await request(app.getHttpServer())
      .post("/api/v2/auth/password")
      .set("Accept-Language", "hi")
      .set("x-client", "mobile")
      .send({ identifier: `nobody-${Date.now()}@hindi.test`, password: "not-this-one" });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error).toMatchObject({ code: "WRONG_PASSWORD", message: "यह ईमेल और पासवर्ड मेल नहीं खाते।" });
  });

  it("says an unknown address in Hindi too", async () => {
    const res = await request(app.getHttpServer()).get("/api/v2/no-such-thing").set("Accept-Language", "hi");
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe("यह रिकॉर्ड नहीं मिला।");
  });
});
